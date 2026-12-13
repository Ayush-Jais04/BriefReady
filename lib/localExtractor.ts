import { parseClientRequest } from './briefEngine'
import { sanitizeParsingResult, validateSpan } from './spanValidator'
import type {
  BriefItem,
  CategoryKey,
  ClientQuestion,
  ParsingResult,
  QuestionPriority,
  RiskLevel,
  SpanOffset,
  VagueTerm,
} from '../types/brief'

export type LocalMatchKind = 'dates' | 'durations' | 'money' | 'pageCounts'

export interface LocalMatch {
  kind: LocalMatchKind
  value: string
  span: SpanOffset
}

export interface LocalMatches {
  dates: LocalMatch[]
  durations: LocalMatch[]
  money: LocalMatch[]
  pageCounts: LocalMatch[]
}

const COST_SPEED_CONFLICT_PATTERNS: readonly RegExp[] = [
  /\blow budget\b/gi,
  /\btight budget\b/gi,
  /\bcheap\b/gi,
  /\baffordable\b/gi,
  /\btight\b/gi,
  /\basap\b/gi,
  /\bquickly\b/gi,
  /\bfast\b/gi,
  /\btomorrow\b/gi,
  /\bthis week\b/gi,
]

const HIGH_COMPLEXITY_CONFLICT_PATTERNS: readonly RegExp[] = [
  /\bfully custom\b/gi,
  /\bcustom[- ]built\b/gi,
  /\bfrom scratch\b/gi,
  /\bbespoke\b/gi,
  /\benterprise\b/gi,
  /\bcustom animations\b/gi,
  /\breal[- ]time\b/gi,
]

export interface LocalConflictResult {
  items: BriefItem[]
  questions: ClientQuestion[]
}

/**
 * Deterministic rule-based conflict detector.
 * Flags opposing constraint groups (cost/speed vs. high-complexity/custom) with exact spans.
 */
export function detectLocalConflicts(rawText: string): LocalConflictResult {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return { items: [], questions: [] }
  }

  const findSpans = (patterns: readonly RegExp[]): SpanOffset[] => {
    const found: SpanOffset[] = []
    for (const pattern of patterns) {
      const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`
      const re = new RegExp(pattern.source, flags)
      let match: RegExpExecArray | null
      while ((match = re.exec(rawText)) !== null) {
        if (match[0].length === 0) {
          re.lastIndex += 1
          continue
        }
        const span = makeSpan(rawText, match.index, match.index + match[0].length)
        if (span && !found.some((existing) => spansOverlap(existing, span))) {
          found.push(span)
        }
      }
    }
    return found.sort((a, b) => a.start - b.start)
  }

  const costSpeedSpans = findSpans(COST_SPEED_CONFLICT_PATTERNS)
  const complexitySpans = findSpans(HIGH_COMPLEXITY_CONFLICT_PATTERNS)

  const quoteA = complexitySpans[0]
  const quoteB = costSpeedSpans[0]
  if (!quoteA || !quoteB) {
    return { items: [], questions: [] }
  }

  const reason = `Custom or high-complexity scope ("${quoteA.text}") directly conflicts with tight cost/speed constraints ("${quoteB.text}").`
  const item: BriefItem = {
    id: `conflict-${quoteA.start}-${quoteB.start}`,
    category: 'constraints',
    label: 'Scope vs. Constraint Conflict',
    value: `"${quoteA.text}" vs. "${quoteB.text}"`,
    status: 'conflict',
    citation: quoteA,
    conflictPair: {
      quoteA,
      quoteB,
      reason,
    },
    riskLevel: 'high',
    reasoning: reason,
    source: 'local',
  }

  const question: ClientQuestion = {
    id: `q-conflict-${quoteA.start}-${quoteB.start}`,
    priority: 1,
    category: 'constraints',
    triggerPhrase: quoteA.text,
    questionText: `You asked for "${quoteA.text}" alongside "${quoteB.text}". Which takes priority if both cannot be met—should we reduce scope to fit the budget/timeline, or adjust budget and timeline for custom work?`,
    impactExplanation: 'Scope Blocker: these requirements pull in opposite directions and cannot be estimated together until reconciled.',
    includedInEmail: true,
    isConflict: true,
  }

  return { items: [item], questions: [question] }
}
export interface LocalExtractionResult extends ParsingResult {
  source: 'local'
  matches: LocalMatches
}

interface LexiconEntry {
  phrase: string
  pattern: string
  riskLevel: RiskLevel
  explanation: string
  priority: QuestionPriority
  question: (matched: string) => string
}

const NUMBER_WORDS =
  'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty'

const MONTH_NAMES =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'

const WEEKDAYS = 'mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?'

const DATE_PATTERNS: readonly RegExp[] = [
  // ISO dates: 2026-12-20
  /\b\d{4}-\d{2}-\d{2}\b/g,
  // Relative deadlines: in 2 weeks, within 5 days, by next Friday
  new RegExp(
    `\\b(?:in|within)\\s+(?:\\d+|${NUMBER_WORDS})\\s+(?:hours?|days?|weeks?|months?|years?)\\b`,
    'gi',
  ),
  new RegExp(
    `\\b(?:by|before|until|on)\\s+(?:next\\s+|this\\s+)?(?:${WEEKDAYS}|eod|eow|end of (?:the )?(?:day|week|month|quarter|year))\\b`,
    'gi',
  ),
  new RegExp(`\\b(?:next|this)\\s+(?:${WEEKDAYS}|week|month|quarter|year)\\b`, 'gi'),
  /\b(?:today|tomorrow)\b/gi,
  // Month + Day: Jan 15, April 15, March 3, January 15th, 2026
  new RegExp(`\\b(?:${MONTH_NAMES})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?\\b`, 'gi'),
  // Day + Month: 15 Jan, 15th of March 2026
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?(?:\\s+of)?\\s+(?:${MONTH_NAMES})(?:,?\\s+\\d{4})?\\b`, 'gi'),
  // Numeric slash dates: 12/20/2026, 12/20
  /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g,
  // Quarters: Q1, Q2 2026
  /\bq[1-4](?:\s+\d{4})?\b/gi,
]

const DURATION_PATTERNS: readonly RegExp[] = [
  // Ranges like 2-3 weeks, 4–6 days
  /\b\d+\s*[-–—]\s*\d+\s+(?:hours?|days?|weeks?|months?|years?)\b/gi,
  // Hyphenated durations: 3-week, 10-day, 48-hour
  new RegExp(`\\b(?:\\d+|${NUMBER_WORDS})-(?:hour|day|week|month|year)s?\\b`, 'gi'),
  // Standard durations: 3 weeks, 10 days, 2 months, 48 hours, two weeks
  new RegExp(`\\b(?:\\d+|${NUMBER_WORDS})\\s+(?:hours?|days?|weeks?|months?|years?)\\b`, 'gi'),
]

const NUM_AMOUNT = '\\d+(?:,\\d{3})*(?:\\.\\d+)?(?:\\s?[km])?'

const MONEY_PATTERNS: readonly RegExp[] = [
  // Qualified symbol ranges or amounts: under $1k, around $1,500–$2,000, $1,500–$2,000, ₹25,000, $500, €800, £1,200
  new RegExp(
    `(?:(?:under|below|up to|around|about|approx\\.?|approximately|max(?:imum)?|min(?:imum)?|over)\\s+)?(?:[$€£₹]|rs\\.?\\s?)\\s?${NUM_AMOUNT}(?:\\s*[-–—to]+\\s*(?:[$€£₹]|rs\\.?\\s?)?\\s?${NUM_AMOUNT})?`,
    'gi',
  ),
  // Currency code prefix: EUR 800, USD 1,500, INR 25000, GBP 500
  new RegExp(`\\b(?:usd|eur|gbp|inr|cad|aud)\\s+${NUM_AMOUNT}(?:\\s*[-–—]\\s*${NUM_AMOUNT})?\\b`, 'gi'),
  // Amount + currency code/word suffix: 500 USD, 25,000 INR, 1000 dollars
  new RegExp(`\\b${NUM_AMOUNT}\\s+(?:usd|eur|gbp|inr|cad|aud|dollars|euros|pounds|rupees)\\b`, 'gi'),
  // Shorthand k/K without currency symbol: e.g., 12k
  /\b\d+(?:\.\d+)?\s?k\b/gi,
]

const PAGE_COUNT_PATTERNS: readonly RegExp[] = [
  // Hyphenated: 3-page site, 5-page website, 10-screen app, one-page site
  new RegExp(`\\b(?:\\d+|${NUMBER_WORDS}|single|one)-(?:page|screen)(?:\\s+(?:web ?site|site|app|portal))?\\b`, 'gi'),
  // Single / one landing page: single landing page, single page
  /\b(?:single|one)\s+(?:landing\s+)?(?:page|screen)\b/gi,
  // N [optional word] pages/screens: 5 pages, 10 screens, about 40 product pages, two pages
  new RegExp(
    `\\b(?:\\d+|${NUMBER_WORDS})\\s+(?:[a-z]+\\s+)?(?:pages?|screens?)\\b`,
    'gi',
  ),
]

export const VAGUE_LEXICON: readonly LexiconEntry[] = [
  {
    phrase: 'ASAP',
    pattern: '\\basap\\b',
    riskLevel: 'high',
    explanation: 'Urgent timeline phrase with no concrete calendar deadline.',
    priority: 2,
    question: (m) => `You mentioned "${m}". What is the exact target launch date, and is it fixed?`,
  },
  {
    phrase: 'as soon as possible',
    pattern: '\\bas soon as possible\\b',
    riskLevel: 'high',
    explanation: 'Urgent timeline phrase with no concrete calendar deadline.',
    priority: 2,
    question: (m) => `You mentioned "${m}". What calendar date do you need this live by?`,
  },
  {
    phrase: 'quickly',
    pattern: '\\bquickly\\b',
    riskLevel: 'high',
    explanation: 'Subjective turnaround expectation with no measurable target.',
    priority: 2,
    question: (m) => `When you say "${m}", what target delivery date or timeframe works for you?`,
  },
  {
    phrase: 'soon',
    pattern: '\\bsoon\\b',
    riskLevel: 'high',
    explanation: 'Unbounded timeline phrase with no concrete date.',
    priority: 2,
    question: (m) => `You mentioned "${m}". What specific date or week are you aiming for?`,
  },
  {
    phrase: 'tight',
    pattern: '\\btight\\b',
    riskLevel: 'high',
    explanation: 'Signals a constrained budget or timeline without stating a concrete limit.',
    priority: 2,
    question: (m) => `You noted "${m}". What specific budget or deadline ceiling should we plan within?`,
  },
  {
    phrase: 'affordable',
    pattern: '\\baffordable\\b',
    riskLevel: 'high',
    explanation: 'Subjective cost expectation with no numerical budget range.',
    priority: 2,
    question: (m) => `You described the budget as "${m}". What budget range is actually set aside?`,
  },
  {
    phrase: 'cheap',
    pattern: '\\bcheap\\b',
    riskLevel: 'high',
    explanation: 'Subjective cost expectation with no numerical budget range.',
    priority: 2,
    question: (m) => `You mentioned "${m}". What budget range are you targeting?`,
  },
  {
    phrase: 'etc.',
    pattern: '\\betc\\.?(?=$|[\\s,;\\)\\]])',
    riskLevel: 'high',
    explanation: 'Open-ended scope placeholder that hides unstated deliverables or features.',
    priority: 1,
    question: (m) => `Could you list every item you meant by "${m}"? Anything unlisted is out of scope.`,
  },
  {
    phrase: 'modern',
    pattern: '\\bmodern\\b',
    riskLevel: 'medium',
    explanation: 'Subjective aesthetic term that requires visual reference examples.',
    priority: 3,
    question: (m) => `When you say "${m}", which 2–3 reference sites capture the look you want?`,
  },
  {
    phrase: 'clean',
    pattern: '\\bclean\\b',
    riskLevel: 'medium',
    explanation: 'Subjective design preference without concrete visual criteria.',
    priority: 3,
    question: (m) => `What does "${m}" look like to you? Please share 2–3 example sites you like.`,
  },
  {
    phrase: 'simple',
    pattern: '\\bsimple\\b',
    riskLevel: 'medium',
    explanation: 'Ambiguous scope modifier; could mean minimal UI or reduced functionality.',
    priority: 1,
    question: (m) => `What should be included vs. excluded when you say "${m}"?`,
  },
  {
    phrase: 'user-friendly',
    pattern: '\\buser[- ]friendly\\b',
    riskLevel: 'medium',
    explanation: 'Subjective usability goal without defined user flows or acceptance checks.',
    priority: 3,
    question: (m) => `For "${m}", which core tasks must a first-time user complete without help?`,
  },
  {
    phrase: 'intuitive',
    pattern: '\\bintuitive\\b',
    riskLevel: 'medium',
    explanation: 'Subjective usability goal without concrete interaction criteria.',
    priority: 3,
    question: (m) => `What makes the flow "${m}" for your users, and which tasks are highest priority?`,
  },
  {
    phrase: 'a few',
    pattern: '\\ba few\\b',
    riskLevel: 'low',
    explanation: 'Imprecise quantity that can shift scope and effort.',
    priority: 2,
    question: (m) => `You wrote "${m}" — what exact count should we scope for?`,
  },
]

function makeSpan(rawText: string, start: number, end: number): SpanOffset | null {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > rawText.length) {
    return null
  }
  const text = rawText.slice(start, end)
  if (!validateSpan(rawText, text, start, end)) return null
  return { start, end, text }
}

function spansOverlap(a: SpanOffset, b: SpanOffset): boolean {
  return a.start < b.end && b.start < a.end
}

function collectPatternMatches(
  rawText: string,
  kind: LocalMatchKind,
  patterns: readonly RegExp[],
): LocalMatch[] {
  const candidates: LocalMatch[] = []

  for (const pattern of patterns) {
    const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`
    const re = new RegExp(pattern.source, flags)
    let match: RegExpExecArray | null
    while ((match = re.exec(rawText)) !== null) {
      if (match[0].length === 0) {
        re.lastIndex += 1
        continue
      }
      const span = makeSpan(rawText, match.index, match.index + match[0].length)
      if (span && span.text.trim().length > 0) {
        candidates.push({ kind, value: span.text, span })
      }
      if (candidates.length >= 100) break
    }
  }

  // Prefer longest match when spans overlap, then earliest position
  candidates.sort(
    (a, b) => b.span.end - b.span.start - (a.span.end - a.span.start) || a.span.start - b.span.start,
  )

  const accepted: LocalMatch[] = []
  for (const candidate of candidates) {
    if (!accepted.some((kept) => spansOverlap(kept.span, candidate.span))) {
      accepted.push(candidate)
    }
  }

  accepted.sort((a, b) => a.span.start - b.span.start)
  return accepted
}

function collectVagueTerms(rawText: string): VagueTerm[] {
  const candidates: VagueTerm[] = []

  for (const entry of VAGUE_LEXICON) {
    const re = new RegExp(entry.pattern, 'gi')
    let match: RegExpExecArray | null
    while ((match = re.exec(rawText)) !== null) {
      if (match[0].length === 0) {
        re.lastIndex += 1
        continue
      }
      const span = makeSpan(rawText, match.index, match.index + match[0].length)
      if (!span) continue
      candidates.push({
        id: `local-vague-${span.start}-${span.end}`,
        phrase: span.text,
        span,
        riskLevel: entry.riskLevel,
        explanation: entry.explanation,
        suggestedQuestion: entry.question(span.text),
      })
    }
  }

  candidates.sort(
    (a, b) => b.span.end - b.span.start - (a.span.end - a.span.start) || a.span.start - b.span.start,
  )

  const accepted: VagueTerm[] = []
  for (const candidate of candidates) {
    if (!accepted.some((kept) => spansOverlap(kept.span, candidate.span))) {
      accepted.push(candidate)
    }
  }

  accepted.sort((a, b) => a.span.start - b.span.start)
  return accepted
}

function mergeVagueLists(base: VagueTerm[], extra: VagueTerm[]): VagueTerm[] {
  const combined = [...base]
  for (const term of extra) {
    const duplicate = combined.some(
      (existing) =>
        (existing.span.start === term.span.start && existing.span.end === term.span.end) ||
        spansOverlap(existing.span, term.span),
    )
    if (!duplicate) {
      combined.push(term)
    }
  }
  return combined.sort((a, b) => a.span.start - b.span.start)
}

function enrichSlotFromLocalMatch(
  items: BriefItem[],
  matches: LocalMatch[],
  matcher: (item: BriefItem) => boolean,
  fallbackItem: (first: LocalMatch) => BriefItem,
): BriefItem[] {
  const primary = matches[0]
  if (!primary) return items

  let updated = false
  const next = items.map((item) => {
    if (!matcher(item)) return item
    updated = true
    if (item.status === 'missing' || item.value === null) {
      return {
        ...item,
        value: primary.value,
        status: 'confirmed' as const,
        citation: primary.span,
        riskLevel: null,
        reasoning: undefined,
        source: 'local' as const,
      }
    }
    return { ...item, source: item.source ?? ('local' as const) }
  })

  if (!updated) {
    next.push(fallbackItem(primary))
  }
  return next
}

function enrichDurationItem(items: BriefItem[], durations: LocalMatch[]): BriefItem[] {
  const primary = durations[0]
  if (!primary) return items

  const hasDuration = items.some(
    (item) =>
      /duration|timeframe|turnaround/i.test(item.label) ||
      (item.category === 'dates' && item.citation && spansOverlap(item.citation, primary.span)),
  )
  if (hasDuration) return items

  return [
    ...items,
    {
      id: 'date-duration',
      category: 'dates',
      label: 'Project duration / timeframe',
      value: primary.value,
      status: 'confirmed',
      citation: primary.span,
      riskLevel: null,
      source: 'local',
    },
  ]
}

/**
 * Deterministic, zero-network rule-based extractor.
 * Scans `rawText` for dates, durations, money/budget figures, page/screen counts,
 * and subjective vague terms with exact `SpanOffset` verification (`rawText.slice(start, end) === text`).
 */
export function runLocalExtractor(rawText: string): LocalExtractionResult {
  if (typeof rawText !== 'string') {
    throw new TypeError('rawText must be a string.')
  }

  const dates = collectPatternMatches(rawText, 'dates', DATE_PATTERNS)
  const durations = collectPatternMatches(rawText, 'durations', DURATION_PATTERNS)
  const money = collectPatternMatches(rawText, 'money', MONEY_PATTERNS)
  const pageCounts = collectPatternMatches(rawText, 'pageCounts', PAGE_COUNT_PATTERNS)
  const lexiconVague = collectVagueTerms(rawText)

  // Leverage the existing deterministic briefEngine for full slot + question coverage,
  // then enrich any missed dates/durations/money/page counts and vague terms.
  const base = rawText.trim().length > 0 ? parseClientRequest(rawText) : { rawText, items: [], vagueTerms: [], questions: [] }

  let items: BriefItem[] = base.items.map((item) => ({ ...item, source: 'local' as const }))

  if (rawText.trim().length > 0) {
    items = enrichSlotFromLocalMatch(
      items,
      money,
      (item) => item.category === 'constraints' && /budget|cost|price|money|fee/i.test(`${item.id} ${item.label}`),
      (first) => ({
        id: 'constraint-budget',
        category: 'constraints',
        label: 'Budget',
        value: first.value,
        status: 'confirmed',
        citation: first.span,
        riskLevel: null,
        source: 'local',
      }),
    )

    items = enrichSlotFromLocalMatch(
      items,
      dates,
      (item) => item.category === 'dates' && /deadline|launch|date|due/i.test(`${item.id} ${item.label}`),
      (first) => ({
        id: 'date-deadline',
        category: 'dates',
        label: 'Launch deadline',
        value: first.value,
        status: 'confirmed',
        citation: first.span,
        riskLevel: null,
        source: 'local',
      }),
    )

    items = enrichSlotFromLocalMatch(
      items,
      pageCounts,
      (item) => item.category === 'deliverables' && /page|screen/i.test(`${item.id} ${item.label}`),
      (first) => ({
        id: 'deliverable-pages',
        category: 'deliverables',
        label: 'Page / screen count',
        value: first.value,
        status: 'confirmed',
        citation: first.span,
        riskLevel: null,
        source: 'local',
      }),
    )

    items = enrichDurationItem(items, durations)
  }

  const vagueTerms = mergeVagueLists(lexiconVague, base.vagueTerms)
  const questions: ClientQuestion[] = [...base.questions]

  const localConflicts = detectLocalConflicts(rawText)
  if (localConflicts.items.length > 0) {
    items = [...localConflicts.items, ...items]
  }
  if (localConflicts.questions.length > 0) {
    questions.unshift(...localConflicts.questions)
  }

  // Ensure any high/medium lexicon term not yet represented in questions gets a clarifying question
  for (const term of lexiconVague) {
    if (term.riskLevel === 'low') continue
    const alreadyCovered = questions.some(
      (q) =>
        q.triggerPhrase.toLowerCase().includes(term.phrase.toLowerCase()) ||
        q.questionText.toLowerCase().includes(term.phrase.toLowerCase()),
    )
    if (!alreadyCovered) {
      const entry = VAGUE_LEXICON.find((e) => new RegExp(e.pattern, 'i').test(term.phrase))
      questions.push({
        id: `q-${term.id}`,
        priority: entry?.priority ?? 2,
        category: 'vague_terms',
        triggerPhrase: term.phrase,
        questionText: term.suggestedQuestion,
        impactExplanation: term.explanation,
        includedInEmail: true,
      })
    }
  }

  const sanitized = sanitizeParsingResult({
    rawText,
    items,
    vagueTerms,
    questions,
    source: 'local',
  })

  return {
    ...sanitized,
    source: 'local',
    matches: {
      dates,
      durations,
      money,
      pageCounts,
    },
  }
}

export function getCategoryMatches(matches: LocalMatches, category: CategoryKey): LocalMatch[] {
  switch (category) {
    case 'dates':
      return [...matches.dates, ...matches.durations]
    case 'constraints':
      return matches.money
    case 'deliverables':
      return matches.pageCounts
    default:
      return []
  }
}
