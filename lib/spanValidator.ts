import type {
  BriefItem,
  CategoryKey,
  ClientQuestion,
  ConflictPair,
  DataSource,
  ItemStatus,
  ParsingResult,
  QuestionPriority,
  RiskLevel,
  SpanOffset,
  VagueTerm,
} from '../types/brief'

/** Appended when a quote cannot be found, so the item can no longer stay confirmed or unclear. */
export const INVALID_CITATION_REASON = 'Invalid citation: quote not found in source text.'

const CATEGORIES: readonly CategoryKey[] = [
  'deliverables',
  'features',
  'constraints',
  'dates',
  'responsibilities',
  'vague_terms',
]

const STATUSES: readonly ItemStatus[] = ['confirmed', 'unclear', 'missing', 'conflict']
const RISKS: readonly RiskLevel[] = ['high', 'medium', 'low']
const PRIORITIES: readonly QuestionPriority[] = [1, 2, 3]
const SOURCES: readonly DataSource[] = ['gemini', 'local', 'merged']

const MAX_ID = 120
const MAX_LABEL = 200
const MAX_VALUE = 500
const MAX_REASON = 2000
const MAX_QUESTION = 2000
const MAX_QUOTE_FOR_REGEX = 300
const MAX_REGEX_HITS = 50

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asInteger(value: number | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value)) return undefined
  return value
}

function clip(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max)
}

function cleanId(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const trimmed = value.trim().replace(/\s+/g, '-').slice(0, MAX_ID)
  return trimmed.length > 0 ? trimmed : fallback
}

function uniqueId(seed: string, used: Set<string>): string {
  const base = seed.length > 0 ? seed : 'item'
  let next = base
  let n = 2
  while (used.has(next)) {
    next = `${base}-${n}`
    n += 1
  }
  used.add(next)
  return next
}

function isCategory(value: unknown): value is CategoryKey {
  return typeof value === 'string' && (CATEGORIES as readonly string[]).includes(value)
}

function isStatus(value: unknown): value is ItemStatus {
  return typeof value === 'string' && (STATUSES as readonly string[]).includes(value)
}

function isRisk(value: unknown): value is RiskLevel {
  return typeof value === 'string' && (RISKS as readonly string[]).includes(value)
}

function isPriority(value: unknown): value is QuestionPriority {
  return typeof value === 'number' && (PRIORITIES as readonly number[]).includes(value)
}

function isSource(value: unknown): value is DataSource {
  return typeof value === 'string' && (SOURCES as readonly string[]).includes(value)
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * True only when `quote` is the exact slice `rawText.slice(start, end)`.
 * Empty quotes fail: a citation with no characters cannot anchor a claim.
 */
export function validateSpan(rawText: string, quote: string, start: number, end: number): boolean {
  if (typeof rawText !== 'string' || typeof quote !== 'string') return false
  if (!Number.isInteger(start) || !Number.isInteger(end)) return false
  if (quote.length === 0) return false
  if (start < 0 || end < start || end > rawText.length) return false
  if (end - start !== quote.length) return false
  return rawText.slice(start, end) === quote
}

function verified(rawText: string, start: number, end: number): SpanOffset | null {
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null
  if (start < 0 || end <= start || end > rawText.length) return null
  const text = rawText.slice(start, end)
  if (!validateSpan(rawText, text, start, end)) return null
  return { start, end, text }
}

function exactOccurrences(rawText: string, quote: string): SpanOffset[] {
  const found: SpanOffset[] = []
  let from = 0
  while (from <= rawText.length - quote.length) {
    const index = rawText.indexOf(quote, from)
    if (index === -1) break
    const span = verified(rawText, index, index + quote.length)
    if (span) found.push(span)
    from = index + 1
    if (found.length >= MAX_REGEX_HITS) break
  }
  return found
}

function regexOccurrences(rawText: string, source: string, flags: string): SpanOffset[] {
  let re: RegExp
  try {
    re = new RegExp(source, flags.includes('g') ? flags : `${flags}g`)
  } catch {
    return []
  }
  const found: SpanOffset[] = []
  let match: RegExpExecArray | null
  while ((match = re.exec(rawText)) !== null) {
    if (match[0].length === 0) {
      re.lastIndex += 1
      continue
    }
    const span = verified(rawText, match.index, match.index + match[0].length)
    if (span && span.text.trim().length > 0) found.push(span)
    if (found.length >= MAX_REGEX_HITS) break
  }
  return found
}

function pickClosest(spans: readonly SpanOffset[], hint: number | undefined): SpanOffset | null {
  const first = spans[0]
  if (!first) return null
  if (hint === undefined) return first
  let best = first
  let bestDistance = Math.abs(best.start - hint)
  for (let i = 1; i < spans.length; i += 1) {
    const candidate = spans[i]
    if (!candidate) continue
    const distance = Math.abs(candidate.start - hint)
    if (distance < bestDistance) {
      best = candidate
      bestDistance = distance
    }
  }
  return best
}

/**
 * Resolves a quote to a verbatim span.
 * Prefers an exact hit at the hints, then the exact occurrence nearest the hint,
 * then a whitespace- or case-tolerant match. Returns null when the quote is not in the source.
 */
export function findExactOrClosestSpan(
  rawText: string,
  quote: string,
  startHint?: number,
  endHint?: number,
): SpanOffset | null {
  if (typeof rawText !== 'string' || typeof quote !== 'string') return null
  if (quote.length === 0 || quote.trim().length === 0) return null
  if (quote.length > rawText.length) return null

  const start = asInteger(startHint)
  const end = asInteger(endHint)

  if (start !== undefined && end !== undefined) {
    const exact = verified(rawText, start, end)
    if (exact && exact.text === quote) return exact
    const inclusive = verified(rawText, start, end + 1)
    if (inclusive && inclusive.text === quote) return inclusive
  }

  if (start !== undefined) {
    const fromStart = verified(rawText, start, start + quote.length)
    if (fromStart && fromStart.text === quote) return fromStart
  }

  const hint = start ?? (end !== undefined ? end - quote.length : undefined)
  const exactHits = exactOccurrences(rawText, quote)
  if (exactHits.length > 0) return pickClosest(exactHits, hint)

  if (quote.length > MAX_QUOTE_FOR_REGEX) return null

  const parts = quote
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0)
    .map(escapeRegExp)

  if (parts.length > 1) {
    const flexible = regexOccurrences(rawText, parts.join('\\s+'), 'g')
    if (flexible.length > 0) return pickClosest(flexible, hint)
  }

  if (quote.length >= 3) {
    const caseFolded = regexOccurrences(rawText, escapeRegExp(quote), 'gi')
    if (caseFolded.length > 0) return pickClosest(caseFolded, hint)
  }

  if (parts.length > 1 && quote.length >= 4) {
    const loose = regexOccurrences(rawText, parts.join('\\s+'), 'gi')
    if (loose.length > 0) return pickClosest(loose, hint)
  }

  return null
}

function recoverSpan(rawText: string, span: SpanOffset | null): SpanOffset | null {
  if (!span || typeof span.text !== 'string') return null
  return findExactOrClosestSpan(rawText, span.text, span.start, span.end)
}

function withInvalidReason(previous: string | undefined): string {
  if (!previous || previous.trim().length === 0) return INVALID_CITATION_REASON
  if (previous.includes(INVALID_CITATION_REASON)) return clip(previous, MAX_REASON)
  return clip(`${INVALID_CITATION_REASON} ${previous}`, MAX_REASON)
}

function invalidateItem(item: BriefItem): BriefItem {
  return {
    id: item.id,
    category: item.category,
    label: item.label,
    value: null,
    status: 'missing',
    citation: null,
    riskLevel: item.riskLevel ?? null,
    reasoning: withInvalidReason(item.reasoning),
    ...(item.needsReview ? { needsReview: true } : {}),
    ...(item.crossCheckNote ? { crossCheckNote: item.crossCheckNote } : {}),
    ...(item.source ? { source: item.source } : {}),
  }
}

function readSpan(value: unknown): SpanOffset | null {
  if (!isRecord(value)) return null
  if (typeof value.text !== 'string') return null
  const start = typeof value.start === 'number' && Number.isFinite(value.start) ? Math.trunc(value.start) : Number.NaN
  const end = typeof value.end === 'number' && Number.isFinite(value.end) ? Math.trunc(value.end) : Number.NaN
  return { start, end, text: value.text }
}

function sanitizeConflictPair(rawText: string, value: unknown): ConflictPair | null {
  if (!isRecord(value)) return null
  const rawA = readSpan(value.quoteA)
  const rawB = readSpan(value.quoteB)
  const quoteA = recoverSpan(rawText, rawA)
  const quoteB = recoverSpan(rawText, rawB)
  if (!quoteA || !quoteB) return null
  const reason =
    typeof value.reason === 'string' && value.reason.trim().length > 0
      ? clip(value.reason.trim(), MAX_REASON)
      : 'These two requirements conflict and need clarification.'
  return { quoteA, quoteB, reason }
}

function sanitizeItem(rawText: string, value: unknown, index: number, used: Set<string>): BriefItem | null {
  if (!isRecord(value)) return null
  if (!isCategory(value.category)) return null
  if (typeof value.label !== 'string' || value.label.trim().length === 0) return null

  const id = uniqueId(cleanId(value.id, `item-${index + 1}`), used)
  const label = clip(value.label.trim(), MAX_LABEL)
  const status: ItemStatus = isStatus(value.status) ? value.status : 'missing'
  const riskLevel = isRisk(value.riskLevel) ? value.riskLevel : null
  const reasoning =
    typeof value.reasoning === 'string' && value.reasoning.trim().length > 0
      ? clip(value.reasoning.trim(), MAX_REASON)
      : undefined
  const statedValue =
    typeof value.value === 'string' ? clip(value.value.trim(), MAX_VALUE) || null : value.value === null ? null : null

  const needsReview = value.needsReview === true ? true : undefined
  const crossCheckNote =
    typeof value.crossCheckNote === 'string' && value.crossCheckNote.trim().length > 0
      ? clip(value.crossCheckNote.trim(), MAX_REASON)
      : undefined
  const source = isSource(value.source) ? value.source : undefined
  const citationSource = value.citationSource === 'reply' ? 'reply' : value.citationSource === 'initial' ? 'initial' : undefined

  const draft: BriefItem = {
    id,
    category: value.category,
    label,
    value: statedValue,
    status,
    citation: readSpan(value.citation),
    riskLevel,
    ...(reasoning ? { reasoning } : {}),
    ...(needsReview ? { needsReview } : {}),
    ...(crossCheckNote ? { crossCheckNote } : {}),
    ...(source ? { source } : {}),
    ...(citationSource ? { citationSource } : {}),
  }

  if (draft.status === 'conflict') {
    const conflictPair = sanitizeConflictPair(rawText, value.conflictPair)
    const citation = recoverSpan(rawText, draft.citation) ?? conflictPair?.quoteA ?? null
    if (!conflictPair) {
      if (!citation) {
        return invalidateItem(draft)
      }
      return {
        ...draft,
        status: 'unclear',
        citation,
        conflictPair: null,
        reasoning: withInvalidReason(draft.reasoning),
      }
    }
    return {
      ...draft,
      citation,
      conflictPair,
      value: draft.value,
    }
  }

  const citation = recoverSpan(rawText, draft.citation)
  if (!citation) {
    if (draft.status === 'confirmed' || draft.status === 'unclear' || draft.citation) {
      return invalidateItem(draft)
    }
    if (draft.value !== null) return invalidateItem(draft)
    return { ...draft, citation: null, status: 'missing' }
  }

  if (draft.status === 'missing' && draft.value === null) {
    return { ...draft, citation: null, status: 'missing' }
  }

  return { ...draft, citation, value: draft.value }
}

function sanitizeVague(rawText: string, value: unknown, index: number, used: Set<string>): VagueTerm | null {
  if (!isRecord(value)) return null
  const phrase = typeof value.phrase === 'string' ? value.phrase : ''
  const span = readSpan(value.span)
  const quote = phrase.trim().length > 0 ? phrase : span?.text ?? ''
  const recovered = findExactOrClosestSpan(rawText, quote, span?.start, span?.end)
  if (!recovered) return null

  const explanation =
    typeof value.explanation === 'string' && value.explanation.trim().length > 0
      ? clip(value.explanation.trim(), MAX_QUESTION)
      : 'This phrase is ambiguous and cannot be estimated as written.'
  const suggested =
    typeof value.suggestedQuestion === 'string' && value.suggestedQuestion.trim().length > 0
      ? clip(value.suggestedQuestion.trim(), MAX_QUESTION)
      : `What does "${recovered.text}" include, specifically?`

  return {
    id: uniqueId(cleanId(value.id, `vague-${recovered.start}-${recovered.end}`), used),
    phrase: recovered.text,
    span: recovered,
    riskLevel: isRisk(value.riskLevel) ? value.riskLevel : 'medium',
    explanation,
    suggestedQuestion: suggested,
  }
}

function sanitizeQuestion(rawText: string, value: unknown, index: number, used: Set<string>): ClientQuestion | null {
  if (!isRecord(value)) return null
  if (typeof value.questionText !== 'string' || value.questionText.trim().length === 0) return null

  const trigger = typeof value.triggerPhrase === 'string' ? value.triggerPhrase : ''
  const recovered = trigger.trim().length > 0 ? findExactOrClosestSpan(rawText, trigger) : null

  return {
    id: uniqueId(cleanId(value.id, `q-${index + 1}`), used),
    priority: isPriority(value.priority) ? value.priority : 3,
    category: isCategory(value.category) ? value.category : 'vague_terms',
    triggerPhrase: recovered ? recovered.text : trigger.trim().slice(0, MAX_LABEL),
    questionText: clip(value.questionText.trim(), MAX_QUESTION),
    impactExplanation:
      typeof value.impactExplanation === 'string' && value.impactExplanation.trim().length > 0
        ? clip(value.impactExplanation.trim(), MAX_QUESTION)
        : 'The estimate stays provisional until this is answered.',
    includedInEmail: typeof value.includedInEmail === 'boolean' ? value.includedInEmail : true,
    ...(value.isConflict === true ? { isConflict: true } : {}),
    ...(value.resolvedByReply === true ? { resolvedByReply: true } : {}),
  }
}

/**
 * Rebuilds a parse so every remaining citation is an exact slice of `rawText`.
 * Quotes that cannot be found are dropped. Confirmed or unclear items that lose
 * their citation are marked missing and cleared, which is the invalid-citation state
 * the status union can represent.
 */
export function sanitizeParsingResult(result: ParsingResult): ParsingResult {
  if (!isRecord(result)) {
    throw new TypeError('ParsingResult must be an object.')
  }
  if (typeof result.rawText !== 'string') {
    throw new TypeError('ParsingResult.rawText must be a string.')
  }

  const rawText = result.rawText
  const itemIds = new Set<string>()
  const vagueIds = new Set<string>()
  const questionIds = new Set<string>()

  const items = (Array.isArray(result.items) ? result.items : [])
    .map((item, index) => sanitizeItem(rawText, item, index, itemIds))
    .filter((item): item is BriefItem => item !== null)

  const vagueTerms = (Array.isArray(result.vagueTerms) ? result.vagueTerms : [])
    .map((term, index) => sanitizeVague(rawText, term, index, vagueIds))
    .filter((term): term is VagueTerm => term !== null)

  const questions = (Array.isArray(result.questions) ? result.questions : [])
    .map((question, index) => sanitizeQuestion(rawText, question, index, questionIds))
    .filter((question): question is ClientQuestion => question !== null)

  const source = isSource(result.source) ? result.source : undefined
  const isFallbackMode = typeof result.isFallbackMode === 'boolean' ? result.isFallbackMode : undefined

  return {
    rawText,
    items,
    vagueTerms,
    questions,
    ...(source ? { source } : {}),
    ...(isFallbackMode !== undefined ? { isFallbackMode } : {}),
  }
}

/**
 * Accepts untrusted model JSON, forces citations to be checked against `rawText`
 * (not against a rawText field the model invented), and drops hallucinated quotes.
 */
export function parseUntrustedResult(value: unknown, rawText: string): ParsingResult {
  if (typeof rawText !== 'string') {
    throw new TypeError('rawText must be a string.')
  }
  const record = isRecord(value) ? value : {}
  const draft: ParsingResult = {
    rawText,
    items: Array.isArray(record.items) ? (record.items as BriefItem[]) : [],
    vagueTerms: Array.isArray(record.vagueTerms) ? (record.vagueTerms as VagueTerm[]) : [],
    questions: Array.isArray(record.questions) ? (record.questions as ClientQuestion[]) : [],
    ...(isSource(record.source) ? { source: record.source } : {}),
    ...(typeof record.isFallbackMode === 'boolean' ? { isFallbackMode: record.isFallbackMode } : {}),
  }
  return sanitizeParsingResult(draft)
}
