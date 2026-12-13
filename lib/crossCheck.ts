import { detectLocalConflicts, runLocalExtractor, type LocalMatch, type LocalMatchKind } from './localExtractor'
import { sanitizeParsingResult } from './spanValidator'
import type { BriefItem, CategoryKey, ClientQuestion, ParsingResult, SpanOffset, VagueTerm } from '../types/brief'

interface CrossCheckBucket {
  kind: LocalMatchKind
  itemId: string
  category: CategoryKey
  label: string
  matchesItem: (item: BriefItem) => boolean
}

const CROSS_CHECK_BUCKETS: readonly CrossCheckBucket[] = [
  {
    kind: 'money',
    itemId: 'constraint-budget',
    category: 'constraints',
    label: 'Budget',
    matchesItem: (item) =>
      item.category === 'constraints' && /budget|cost|price|money|fee|rate/i.test(`${item.id} ${item.label}`),
  },
  {
    kind: 'dates',
    itemId: 'date-deadline',
    category: 'dates',
    label: 'Launch deadline',
    matchesItem: (item) =>
      item.category === 'dates' && !/duration|timeframe|turnaround/i.test(`${item.id} ${item.label}`),
  },
  {
    kind: 'durations',
    itemId: 'date-duration',
    category: 'dates',
    label: 'Project duration / timeframe',
    matchesItem: (item) =>
      (item.category === 'dates' || item.category === 'constraints') &&
      /duration|timeframe|turnaround|timeline|schedule|window/i.test(`${item.id} ${item.label}`),
  },
  {
    kind: 'pageCounts',
    itemId: 'deliverable-pages',
    category: 'deliverables',
    label: 'Page / screen count',
    matchesItem: (item) =>
      item.category === 'deliverables' && /page|screen/i.test(`${item.id} ${item.label}`),
  },
]

function normalizeForCompare(value: string): string {
  return value
    .toLowerCase()
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/\b(\d+(?:\.\d+)?)\s*k\b/g, (_, n: string) => String(Math.round(Number(n) * 1000)))
    .replace(/\s+/g, ' ')
    .trim()
}

function extractNumbers(value: string): string[] {
  const normalized = normalizeForCompare(value)
  return normalized.match(/\d+(?:\.\d+)?/g) ?? []
}

function spansOverlap(a: SpanOffset, b: SpanOffset): boolean {
  return a.start < b.end && b.start < a.end
}

function valuesAgree(item: BriefItem, localMatch: LocalMatch): boolean {
  if (item.status === 'missing' || item.value === null || item.value.trim().length === 0) {
    return false
  }

  const geminiNorm = normalizeForCompare(item.value)
  const localNorm = normalizeForCompare(localMatch.span.text)

  if (geminiNorm === localNorm || geminiNorm.includes(localNorm) || localNorm.includes(geminiNorm)) {
    return true
  }

  const geminiNums = extractNumbers(item.value)
  const localNums = extractNumbers(localMatch.span.text)
  if (geminiNums.length > 0 && localNums.length > 0) {
    const allLocalPresent = localNums.every((n) => geminiNums.includes(n))
    if (allLocalPresent && item.citation && spansOverlap(item.citation, localMatch.span)) {
      return true
    }
    return false
  }

  if (item.citation && spansOverlap(item.citation, localMatch.span)) {
    return true
  }

  return false
}

function isDuplicateSpan(existing: readonly VagueTerm[], candidate: VagueTerm): boolean {
  return existing.some(
    (term) =>
      (term.span.start === candidate.span.start && term.span.end === candidate.span.end) ||
      (spansOverlap(term.span, candidate.span) &&
        term.phrase.toLowerCase() === candidate.phrase.toLowerCase()),
  )
}

/**
 * Cross-checks Gemini's structured extraction against the deterministic local extractor.
 * Flags discrepancies with `needsReview: true` and `crossCheckNote`, and merges any missed
 * high-risk vague terms without duplicating spans.
 */
export function crossCheckWithLocal(geminiResult: ParsingResult, rawText: string): ParsingResult {
  const sanitizedGemini = sanitizeParsingResult({
    ...geminiResult,
    rawText,
  })

  const local = runLocalExtractor(rawText)
  let changed = false

  const items: BriefItem[] = sanitizedGemini.items.map((item) => ({
    ...item,
    source: item.source ?? ('gemini' as const),
  }))

  for (const bucket of CROSS_CHECK_BUCKETS) {
    const localMatches = local.matches[bucket.kind]
    if (localMatches.length === 0) continue

    const primaryLocal = localMatches[0]
    if (!primaryLocal) continue

    const matchingIndices: number[] = []
    items.forEach((item, index) => {
      if (bucket.matchesItem(item)) matchingIndices.push(index)
    })

    if (matchingIndices.length === 0) {
      // For durations, if a deadline item already captures the exact same span (e.g., "in 2 weeks"),
      // avoid adding a redundant duration row.
      if (
        bucket.kind === 'durations' &&
        items.some(
          (item) =>
            item.category === 'dates' &&
            item.citation !== null &&
            spansOverlap(item.citation, primaryLocal.span),
        )
      ) {
        continue
      }

      changed = true
      items.push({
        id: bucket.itemId,
        category: bucket.category,
        label: bucket.label,
        value: primaryLocal.value,
        status: 'unclear',
        citation: primaryLocal.span,
        riskLevel: 'medium',
        needsReview: true,
        crossCheckNote: `Local rule extractor detected '${primaryLocal.span.text}' — please verify.`,
        source: 'local',
      })
      continue
    }

    for (const idx of matchingIndices) {
      const current = items[idx]
      if (!current) continue

      // Check whether any local match in this bucket agrees with Gemini's extracted value
      const agreed = localMatches.some((candidate) => valuesAgree(current, candidate))
      if (!agreed) {
        const conflicting =
          localMatches.find((candidate) => !valuesAgree(current, candidate)) ?? primaryLocal
        changed = true
        items[idx] = {
          ...current,
          needsReview: true,
          crossCheckNote: `Local rule extractor detected '${conflicting.span.text}' — please verify.`,
          source: 'merged',
        }
      }
    }
  }

  const vagueTerms: VagueTerm[] = [...sanitizedGemini.vagueTerms]
  for (const localTerm of local.vagueTerms) {
    if (localTerm.riskLevel !== 'high') continue
    if (!isDuplicateSpan(vagueTerms, localTerm)) {
      changed = true
      vagueTerms.push(localTerm)
    }
  }
  vagueTerms.sort((a, b) => a.span.start - b.span.start)

  const questions: ClientQuestion[] = [...sanitizedGemini.questions]
  const localConflicts = detectLocalConflicts(rawText)
  for (const conflictItem of localConflicts.items) {
    const pair = conflictItem.conflictPair
    if (!pair) continue

    const alreadyFlagged = items.some((existing) => {
      if (existing.status !== 'conflict' || !existing.conflictPair) return false
      const ep = existing.conflictPair
      const sameOrder = spansOverlap(ep.quoteA, pair.quoteA) && spansOverlap(ep.quoteB, pair.quoteB)
      const swappedOrder = spansOverlap(ep.quoteA, pair.quoteB) && spansOverlap(ep.quoteB, pair.quoteA)
      return sameOrder || swappedOrder
    })

    if (!alreadyFlagged) {
      changed = true
      items.unshift(conflictItem)
      const matchingQuestion = localConflicts.questions[0]
      if (matchingQuestion) {
        questions.unshift(matchingQuestion)
      }
    }
  }

  return sanitizeParsingResult({
    rawText,
    items,
    vagueTerms,
    questions,
    source: changed ? 'merged' : sanitizedGemini.source ?? 'gemini',
    isFallbackMode: sanitizedGemini.isFallbackMode ?? false,
  })
}
