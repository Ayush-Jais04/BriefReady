'use client'

import { create } from 'zustand'
import { parseOfflineRequest } from '../lib/mockParser'
import { sanitizeParsingResult, validateSpan } from '../lib/spanValidator'
import type { BriefItem, ClientQuestion, ParsingResult, SpanOffset, VagueTerm } from '../types/brief'

export type BriefTab = 'brief' | 'checklist' | 'questions'

const TABS: readonly BriefTab[] = ['brief', 'checklist', 'questions']

export interface WorkspaceState {
  rawText: string
  items: BriefItem[]
  vagueTerms: VagueTerm[]
  questions: ClientQuestion[]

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
  activeTab: 'brief' as BriefTab,
  selectedItemId: null as string | null,
  hoveredItemId: null as string | null,
  hoveredSpan: null as SpanOffset | null,
  isParsing: false,
  parseError: null as string | null,
}

let parseGeneration = 0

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

function findItemForSpan(items: readonly BriefItem[], span: SpanOffset): BriefItem | null {
  const exact = items.find(
    (item) => item.citation !== null && item.citation.start === span.start && item.citation.end === span.end,
  )
  if (exact) return exact

  const overlapping = items
    .filter((item): item is BriefItem & { citation: SpanOffset } => item.citation !== null && spansOverlap(item.citation, span))
    .sort((a, b) => {
      const aLen = a.citation.end - a.citation.start
      const bLen = b.citation.end - b.citation.start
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
    if (typeof text !== 'string') {
      set({ isParsing: false, parseError: 'Request text must be a string.' })
      return
    }
    set({
      rawText: text,
      items: [],
      vagueTerms: [],
      questions: [],
      isParsing: false,
      parseError: null,
      selectedItemId: null,
      hoveredItemId: null,
      hoveredSpan: null,
    })
  },

  parseRawText: async (text) => {
    const generation = (parseGeneration += 1)
    if (typeof text !== 'string') {
      set({ isParsing: false, parseError: 'Request text must be a string.' })
      return
    }

    set({
      rawText: text,
      items: [],
      vagueTerms: [],
      questions: [],
      isParsing: true,
      parseError: null,
      selectedItemId: null,
      hoveredItemId: null,
      hoveredSpan: null,
    })

    try {
      const clean = sanitizeParsingResult(parseOfflineRequest(text))
      await Promise.resolve()
      if (generation !== parseGeneration) return
      commitResult(clean, set)
    } catch (error) {
      if (generation !== parseGeneration) return
      set({
        isParsing: false,
        parseError: errorMessage(error),
        items: [],
        vagueTerms: [],
        questions: [],
        selectedItemId: null,
        hoveredItemId: null,
        hoveredSpan: null,
      })
    }
  },

  applyParsingResult: (result) => {
    parseGeneration += 1
    try {
      commitResult(sanitizeParsingResult(result), set)
    } catch (error) {
      set({ isParsing: false, parseError: errorMessage(error) })
    }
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
          }
        }
        return {
          ...item,
          value: trimmed,
          status: item.status === 'missing' ? 'confirmed' : item.status,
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
    set({ ...initialData, items: [], vagueTerms: [], questions: [] })
  },

  loadSample: (sampleText) => {
    if (typeof sampleText !== 'string') {
      set({ isParsing: false, parseError: 'Sample text must be a string.' })
      return
    }
    void get().parseRawText(sampleText)
  },
}))
