'use client'

import { create } from 'zustand'
import { runLocalExtractor } from '../lib/localExtractor'
import { buildDeterministicMergeFallback, type MergeResponsePayload } from '../lib/mergeFallback'
import { findExactOrClosestSpan, sanitizeParsingResult, validateSpan } from '../lib/spanValidator'
import type {
  BriefItem,
  ChangeLogEntry,
  ClientQuestion,
  DataSource,
  ParsingResult,
  SpanOffset,
  VagueTerm,
} from '../types/brief'

export type BriefTab = 'brief' | 'checklist' | 'questions' | 'changelog'

const TABS: readonly BriefTab[] = ['brief', 'checklist', 'questions', 'changelog']
const API_TIMEOUT_MS = 15_000

export interface WorkspaceState {
  rawText: string
  items: BriefItem[]
  vagueTerms: VagueTerm[]
  questions: ClientQuestion[]
  source: DataSource | undefined
  isFallbackMode: boolean
  fallbackBannerDismissed: boolean

  // Client-Reply Merge & Change Log
  replyText: string
  changeLog: ChangeLogEntry[]
  isMerging: boolean
  mergeError: string | null

  // Selection & Interactivity State
  activeTab: BriefTab
  selectedItemId: string | null
  hoveredItemId: string | null
  hoveredSpan: SpanOffset | null

  // Async & Processing
  isParsing: boolean
  parseError: string | null

  // Actions
  setRawText: (text: string) => void
  parseRawText: (text: string) => Promise<void>
  applyParsingResult: (result: ParsingResult) => void
  mergeClientReply: (replyText: string) => Promise<void>
  dismissFallbackBanner: () => void
  setActiveTab: (tab: BriefTab) => void
  selectItem: (id: string | null) => void
  selectSpan: (span: SpanOffset) => void
  setHoveredItem: (id: string | null, span?: SpanOffset | null) => void
  updateItemValue: (id: string, newValue: string) => void
  toggleQuestionEmail: (id: string) => void
  resetWorkspace: () => void
  loadSample: (sampleText: string) => void
}

const initialData = {
  rawText: '',
  items: [] as BriefItem[],
  vagueTerms: [] as VagueTerm[],
  questions: [] as ClientQuestion[],
  source: undefined as DataSource | undefined,
  isFallbackMode: false,
  fallbackBannerDismissed: false,
  replyText: '',
  changeLog: [] as ChangeLogEntry[],
  isMerging: false,
  mergeError: null as string | null,
  activeTab: 'brief' as BriefTab,
  selectedItemId: null as string | null,
  hoveredItemId: null as string | null,
  hoveredSpan: null as SpanOffset | null,
  isParsing: false,
  parseError: null as string | null,
}

let parseGeneration = 0
let activeController: AbortController | null = null

function abortInFlight(): void {
  if (activeController) {
    activeController.abort()
    activeController = null
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    const message = error.message.trim()
    if (message.length > 0) return message.slice(0, 500)
  }
  return 'Could not parse this request.'
}

function isTab(value: string): value is BriefTab {
  return (TABS as readonly string[]).includes(value)
}

function isValidSpanForText(rawText: string, span: SpanOffset | null | undefined): span is SpanOffset {
  if (!span) return false
  return validateSpan(rawText, span.text, span.start, span.end)
}

function spansOverlap(a: SpanOffset, b: SpanOffset): boolean {
  return a.start < b.end && b.start < a.end
}

function itemMatchesSpan(item: BriefItem, span: SpanOffset): boolean {
  const candidates = [item.citation, item.conflictPair?.quoteA, item.conflictPair?.quoteB].filter(
    (c): c is SpanOffset => Boolean(c),
  )
  return candidates.some((c) => spansOverlap(c, span))
}

function findItemForSpan(items: readonly BriefItem[], span: SpanOffset): BriefItem | null {
  const exact = items.find((item) => {
    const candidates = [item.citation, item.conflictPair?.quoteA, item.conflictPair?.quoteB].filter(
      (c): c is SpanOffset => Boolean(c),
    )
    return candidates.some((c) => c.start === span.start && c.end === span.end)
  })
  if (exact) return exact

  const overlapping = items
    .filter((item) => itemMatchesSpan(item, span))
    .sort((a, b) => {
      const aLen = a.citation ? a.citation.end - a.citation.start : Number.MAX_SAFE_INTEGER
      const bLen = b.citation ? b.citation.end - b.citation.start : Number.MAX_SAFE_INTEGER
      return aLen - bLen
    })

  return overlapping[0] ?? null
}

function selectedCitation(items: readonly BriefItem[], selectedItemId: string | null): SpanOffset | null {
  if (!selectedItemId) return null
  return items.find((entry) => entry.id === selectedItemId)?.citation ?? null
}

function commitResult(
  result: ParsingResult,
  set: (partial: Partial<WorkspaceState>) => void,
): void {
  set({
    rawText: result.rawText,
    items: result.items,
    vagueTerms: result.vagueTerms,
    questions: result.questions,
    source: result.source,
    isFallbackMode: Boolean(result.isFallbackMode),
    isParsing: false,
    parseError: null,
    selectedItemId: null,
    hoveredItemId: null,
    hoveredSpan: null,
  })
}

export const useBriefStore = create<WorkspaceState>((set, get) => ({
  ...initialData,

  setRawText: (text) => {
    parseGeneration += 1
    abortInFlight()
    if (typeof text !== 'string') {
      set({ isParsing: false, parseError: 'Request text must be a string.' })
      return
    }
    set({
      rawText: text,
      items: [],
      vagueTerms: [],
      questions: [],
      source: undefined,
      isFallbackMode: false,
      fallbackBannerDismissed: false,
      replyText: '',
      changeLog: [],
      isMerging: false,
      mergeError: null,
      isParsing: false,
      parseError: null,
      selectedItemId: null,
      hoveredItemId: null,
      hoveredSpan: null,
    })
  },

  parseRawText: async (text) => {
    const generation = (parseGeneration += 1)
    abortInFlight()

    if (typeof text !== 'string') {
      set({ isParsing: false, parseError: 'Request text must be a string.' })
      return
    }

    if (text.trim().length === 0) {
      commitResult({ rawText: text, items: [], vagueTerms: [], questions: [], isFallbackMode: false }, set)
      return
    }

    const controller = new AbortController()
    activeController = controller
    const timeoutId = setTimeout(() => controller.abort(new Error('Request timed out')), API_TIMEOUT_MS)

    set({
      rawText: text,
      isParsing: true,
      parseError: null,
      isFallbackMode: false,
      fallbackBannerDismissed: false,
      replyText: '',
      changeLog: [],
      isMerging: false,
      mergeError: null,
      selectedItemId: null,
      hoveredItemId: null,
      hoveredSpan: null,
    })

    try {
      const response = await fetch('/api/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText: text }),
        signal: controller.signal,
      })

      if (!response.ok) {
        throw new Error(`Parse API failed with status ${response.status}.`)
      }

      const data = (await response.json()) as ParsingResult
      if (generation !== parseGeneration) return

      const clean = sanitizeParsingResult({
        ...data,
        rawText: text,
        isFallbackMode: Boolean(data.isFallbackMode),
      })
      commitResult(clean, set)
    } catch {
      if (generation !== parseGeneration) return

      try {
        const localResult = runLocalExtractor(text)
        const fallback: ParsingResult = {
          rawText: localResult.rawText,
          items: localResult.items,
          vagueTerms: localResult.vagueTerms,
          questions: localResult.questions,
          source: 'local',
          isFallbackMode: true,
        }
        commitResult(sanitizeParsingResult(fallback), set)
      } catch (fallbackError) {
        if (generation !== parseGeneration) return
        set({
          isParsing: false,
          isFallbackMode: true,
          parseError: errorMessage(fallbackError),
          items: [],
          vagueTerms: [],
          questions: [],
          selectedItemId: null,
          hoveredItemId: null,
          hoveredSpan: null,
        })
      }
    } finally {
      clearTimeout(timeoutId)
      if (activeController === controller) {
        activeController = null
      }
    }
  },

  applyParsingResult: (result) => {
    parseGeneration += 1
    abortInFlight()
    try {
      commitResult(sanitizeParsingResult(result), set)
    } catch (error) {
      set({ isParsing: false, parseError: errorMessage(error) })
    }
  },

  mergeClientReply: async (replyText) => {
    if (typeof replyText !== 'string' || replyText.trim().length === 0) {
      set({ mergeError: 'Please paste a client reply before merging.' })
      return
    }

    const { items, questions, changeLog } = get()
    if (items.length === 0) {
      set({ mergeError: 'Parse a client request before merging a follow-up reply.' })
      return
    }

    set({ isMerging: true, mergeError: null })

    let payload: MergeResponsePayload
    try {
      const response = await fetch('/api/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentItems: items,
          currentQuestions: questions,
          replyText,
        }),
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      })

      if (!response.ok) {
        throw new Error(`Merge API failed with status ${response.status}.`)
      }

      payload = (await response.json()) as MergeResponsePayload
    } catch {
      payload = buildDeterministicMergeFallback(items, questions, replyText)
    }

    const timestamp = new Date().toISOString()
    const newEntries: ChangeLogEntry[] = []
    const updateMap = new Map<string, (typeof payload.updates)[number]>()

    for (const update of Array.isArray(payload.updates) ? payload.updates : []) {
      const verified = findExactOrClosestSpan(
        replyText,
        update.replyQuote.text,
        update.replyQuote.start,
        update.replyQuote.end,
      )
      if (!verified || !validateSpan(replyText, verified.text, verified.start, verified.end)) continue
      updateMap.set(update.itemId, { ...update, replyQuote: verified })
    }

    const nextItems: BriefItem[] = items.map((item) => {
      const update = updateMap.get(item.id)
      if (!update) return item

      newEntries.push({
        id: `chg-${Date.now()}-${item.id}`,
        timestamp,
        itemId: item.id,
        itemLabel: item.label,
        category: item.category,
        previousStatus: item.status,
        newStatus: update.newStatus,
        previousValue: item.value,
        newValue: update.newValue,
        replyQuote: update.replyQuote,
      })

      return {
        ...item,
        status: update.newStatus,
        value: update.newValue,
        citation: update.replyQuote,
        citationSource: 'reply',
        needsReview: false,
        crossCheckNote: undefined,
        conflictPair: null,
        reasoning: update.newStatus === 'confirmed' ? undefined : item.reasoning,
      }
    })

    for (const newItem of Array.isArray(payload.newItems) ? payload.newItems : []) {
      if (!newItem.citation) continue
      const verified = findExactOrClosestSpan(
        replyText,
        newItem.citation.text,
        newItem.citation.start,
        newItem.citation.end,
      )
      if (!verified || !validateSpan(replyText, verified.text, verified.start, verified.end)) continue
      if (nextItems.some((it) => it.id === newItem.id)) continue

      const normalizedItem: BriefItem = {
        ...newItem,
        citation: verified,
        citationSource: 'reply',
      }
      nextItems.push(normalizedItem)
      newEntries.push({
        id: `chg-${Date.now()}-${normalizedItem.id}`,
        timestamp,
        itemId: normalizedItem.id,
        itemLabel: normalizedItem.label,
        category: normalizedItem.category,
        previousStatus: 'missing',
        newStatus: normalizedItem.status,
        previousValue: null,
        newValue: normalizedItem.value,
        replyQuote: verified,
      })
    }

    const resolvedIds = new Set(Array.isArray(payload.resolvedQuestionIds) ? payload.resolvedQuestionIds : [])
    const nextQuestions = questions.map((q) =>
      resolvedIds.has(q.id) ? { ...q, resolvedByReply: true, includedInEmail: false } : q,
    )

    set({
      replyText,
      items: nextItems,
      questions: nextQuestions,
      changeLog: [...changeLog, ...newEntries],
      isMerging: false,
      mergeError: null,
      ...(payload.isFallbackMode ? { isFallbackMode: true, fallbackBannerDismissed: false } : {}),
    })
  },

  dismissFallbackBanner: () => {
    set({ fallbackBannerDismissed: true })
  },

  setActiveTab: (tab) => {
    if (!isTab(tab)) return
    set({ activeTab: tab })
  },

  selectItem: (id) => {
    if (id === null) {
      set({ selectedItemId: null, hoveredSpan: null })
      return
    }
    if (typeof id !== 'string') return
    const item = get().items.find((entry) => entry.id === id) ?? null
    if (!item) {
      set({ selectedItemId: null, hoveredSpan: null })
      return
    }
    set({
      selectedItemId: item.id,
      hoveredSpan: item.citation ?? null,
    })
  },

  selectSpan: (span) => {
    const { rawText, items } = get()
    if (!isValidSpanForText(rawText, span)) return

    const match = findItemForSpan(items, span)
    if (match) {
      set({
        selectedItemId: match.id,
        hoveredSpan: match.citation ?? span,
        activeTab: 'brief',
      })
      return
    }

    set({
      selectedItemId: null,
      hoveredSpan: span,
    })
  },

  setHoveredItem: (id, span) => {
    const { rawText, items, selectedItemId } = get()

    if (id === null) {
      if (isValidSpanForText(rawText, span)) {
        const match = findItemForSpan(items, span)
        set({
          hoveredItemId: match ? match.id : null,
          hoveredSpan: span,
        })
        return
      }
      set({
        hoveredItemId: null,
        hoveredSpan: selectedCitation(items, selectedItemId),
      })
      return
    }

    if (typeof id !== 'string') return
    const item = items.find((entry) => entry.id === id) ?? null
    if (!item) {
      set({
        hoveredItemId: null,
        hoveredSpan: selectedCitation(items, selectedItemId),
      })
      return
    }

    const nextSpan = isValidSpanForText(rawText, span) ? span : item.citation ?? null
    set({
      hoveredItemId: item.id,
      hoveredSpan: nextSpan,
    })
  },

  updateItemValue: (id, newValue) => {
    if (typeof id !== 'string' || id.length === 0 || typeof newValue !== 'string') return
    const trimmed = newValue.trim()

    set({
      items: get().items.map((item) => {
        if (item.id !== id) return item
        if (trimmed.length === 0) {
          return {
            ...item,
            value: null,
            status: item.citation ? 'unclear' : 'missing',
            needsReview: false,
            crossCheckNote: undefined,
          }
        }
        return {
          ...item,
          value: trimmed,
          status: item.status === 'missing' ? 'confirmed' : item.status,
          needsReview: false,
          crossCheckNote: undefined,
        }
      }),
    })
  },

  toggleQuestionEmail: (id) => {
    if (typeof id !== 'string' || id.length === 0) return
    set({
      questions: get().questions.map((question) =>
        question.id === id ? { ...question, includedInEmail: !question.includedInEmail } : question,
      ),
    })
  },

  resetWorkspace: () => {
    parseGeneration += 1
    abortInFlight()
    set({ ...initialData, items: [], vagueTerms: [], questions: [], replyText: '', changeLog: [], mergeError: null })
  },

  loadSample: (sampleText) => {
    if (typeof sampleText !== 'string') {
      set({ isParsing: false, parseError: 'Sample text must be a string.' })
      return
    }
    set({ replyText: '', changeLog: [], mergeError: null })
    void get().parseRawText(sampleText)
  },
}))
