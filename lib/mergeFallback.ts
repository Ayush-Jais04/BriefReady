import { runLocalExtractor } from './localExtractor'
import { findExactOrClosestSpan, validateSpan } from './spanValidator'
import type { BriefItem, ClientQuestion, ItemStatus, SpanOffset } from '../types/brief'

export interface MergeUpdate {
  itemId: string
  newStatus: Extract<ItemStatus, 'confirmed' | 'unclear'>
  newValue: string
  replyQuote: SpanOffset
}

export interface MergeResponsePayload {
  updates: MergeUpdate[]
  newItems?: BriefItem[]
  resolvedQuestionIds: string[]
  isFallbackMode: boolean
}

function isOpenStatus(status: ItemStatus): boolean {
  return status === 'missing' || status === 'unclear' || status === 'conflict'
}

function verifyReplySpan(replyText: string, span: SpanOffset | null | undefined): SpanOffset | null {
  if (!span || typeof span.text !== 'string') return null
  const found = findExactOrClosestSpan(replyText, span.text, span.start, span.end)
  if (!found) return null
  if (!validateSpan(replyText, found.text, found.start, found.end)) return null
  return found
}

function findMatchingQuestionIds(
  questions: readonly ClientQuestion[],
  item: Pick<BriefItem, 'id' | 'category' | 'label'>,
  replyValue: string,
): string[] {
  const matched: string[] = []
  const itemKeywords = `${item.id} ${item.label} ${replyValue}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4)

  for (const q of questions) {
    if (q.resolvedByReply) continue
    if (q.id === `q-${item.id}`) {
      matched.push(q.id)
      continue
    }
    if (q.category === item.category) {
      const qLower = `${q.questionText} ${q.triggerPhrase}`.toLowerCase()
      if (itemKeywords.some((kw) => qLower.includes(kw))) {
        matched.push(q.id)
      }
    }
  }
  return matched
}

/**
 * Deterministic fallback for /api/merge when Gemini API is unavailable or fails.
 * Uses `runLocalExtractor(replyText)` to match concrete dates, budgets, page counts,
 * durations, and confirmed slots/features into open brief items.
 */
export function buildDeterministicMergeFallback(
  currentItems: readonly BriefItem[],
  currentQuestions: readonly ClientQuestion[],
  replyText: string,
): MergeResponsePayload {
  const local = runLocalExtractor(replyText)
  const updates: MergeUpdate[] = []
  const newItems: BriefItem[] = []
  const resolvedSet = new Set<string>()
  const updatedItemIds = new Set<string>()

  const applyUpdate = (item: BriefItem, newValue: string, rawSpan: SpanOffset | null | undefined) => {
    if (updatedItemIds.has(item.id)) return
    const verified = verifyReplySpan(replyText, rawSpan)
    if (!verified) return
    updatedItemIds.add(item.id)
    updates.push({
      itemId: item.id,
      newStatus: 'confirmed',
      newValue,
      replyQuote: verified,
    })
    for (const qid of findMatchingQuestionIds(currentQuestions, item, newValue)) {
      resolvedSet.add(qid)
    }
  }

  // 1. Direct matchers for core numeric/concrete buckets (page counts, budgets, deadlines, durations)
  const pageMatch = local.matches.pageCounts[0]
  if (pageMatch) {
    const target = currentItems.find(
      (it) => isOpenStatus(it.status) && it.category === 'deliverables' && /page|screen/i.test(`${it.id} ${it.label}`),
    )
    if (target) applyUpdate(target, pageMatch.value, pageMatch.span)
  }

  const moneyMatch = local.matches.money[0]
  if (moneyMatch) {
    const target = currentItems.find(
      (it) =>
        isOpenStatus(it.status) &&
        it.category === 'constraints' &&
        /budget|cost|price|money|fee/i.test(`${it.id} ${it.label}`),
    )
    if (target) applyUpdate(target, moneyMatch.value, moneyMatch.span)
  }

  const dateMatch = local.matches.dates[0]
  if (dateMatch) {
    const target = currentItems.find(
      (it) =>
        isOpenStatus(it.status) &&
        it.category === 'dates' &&
        !/duration|timeframe|turnaround/i.test(`${it.id} ${it.label}`),
    )
    if (target) applyUpdate(target, dateMatch.value, dateMatch.span)
  }

  const durationMatch = local.matches.durations[0]
  if (durationMatch) {
    const target = currentItems.find(
      (it) =>
        isOpenStatus(it.status) &&
        (it.category === 'dates' || it.category === 'constraints') &&
        /duration|timeframe|turnaround/i.test(`${it.id} ${it.label}`),
    )
    if (target) applyUpdate(target, durationMatch.value, durationMatch.span)
  }

  // 2. Match any confirmed slots/features extracted from replyText
  for (const localItem of local.items) {
    if (localItem.status !== 'confirmed' || !localItem.value || !localItem.citation) continue

    const exactTarget = currentItems.find((it) => {
      if (!isOpenStatus(it.status)) return false
      if (it.id === localItem.id) return true
      if (localItem.category === 'features') {
        return (
          it.id === 'features-core' ||
          (it.value !== null && it.value.toLowerCase() === localItem.value?.toLowerCase())
        )
      }
      return it.category === localItem.category && it.label.toLowerCase() === localItem.label.toLowerCase()
    })

    if (exactTarget) {
      applyUpdate(exactTarget, localItem.value, localItem.citation)
      continue
    }

    // If a confirmed feature (e.g. Payments / Stripe) was mentioned in the reply and isn't in currentItems yet
    if (
      localItem.category === 'features' &&
      !currentItems.some((it) => it.id === localItem.id || it.value?.toLowerCase() === localItem.value?.toLowerCase())
    ) {
      const verified = verifyReplySpan(replyText, localItem.citation)
      if (!verified) continue
      const newItem: BriefItem = {
        ...localItem,
        citation: verified,
        citationSource: 'reply',
        source: 'local',
      }
      newItems.push(newItem)
      for (const qid of findMatchingQuestionIds(currentQuestions, newItem, localItem.value)) {
        resolvedSet.add(qid)
      }
    }
  }

  return {
    updates,
    ...(newItems.length > 0 ? { newItems } : {}),
    resolvedQuestionIds: [...resolvedSet],
    isFallbackMode: true,
  }
}
