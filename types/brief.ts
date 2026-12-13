export type ItemStatus = 'confirmed' | 'unclear' | 'missing' | 'conflict'
export type RiskLevel = 'high' | 'medium' | 'low'
/** 1: Scope Blocker, 2: Cost Driver, 3: Quality Definition */
export type QuestionPriority = 1 | 2 | 3

export type CategoryKey =
  | 'deliverables'
  | 'features'
  | 'constraints'
  | 'dates'
  | 'responsibilities'
  | 'vague_terms'

/** Character offsets into the raw request. `text` is the exact `rawText.slice(start, end)`. */
export interface SpanOffset {
  start: number
  end: number
  text: string
}

export interface ConflictPair {
  quoteA: SpanOffset
  quoteB: SpanOffset
  reason: string
}

export type DataSource = 'gemini' | 'local' | 'merged'

export interface BriefItem {
  id: string
  category: CategoryKey
  label: string
  /** `null` means the field was not stated and should render as "To be confirmed". */
  value: string | null
  status: ItemStatus
  /** Required for `confirmed` and `unclear`. Absent only when `status` is `missing`. */
  citation: SpanOffset | null
  conflictPair?: ConflictPair | null
  riskLevel?: RiskLevel | null
  reasoning?: string
  needsReview?: boolean
  crossCheckNote?: string
  source?: DataSource
  citationSource?: 'initial' | 'reply'
}

export interface VagueTerm {
  id: string
  phrase: string
  span: SpanOffset
  riskLevel: RiskLevel
  explanation: string
  suggestedQuestion: string
}

export interface ClientQuestion {
  id: string
  /** 1 = Critical Scope, 2 = Budget/Time, 3 = Preference */
  priority: QuestionPriority
  category: CategoryKey
  triggerPhrase: string
  questionText: string
  impactExplanation: string
  includedInEmail: boolean
  isConflict?: boolean
  resolvedByReply?: boolean
}

export interface ChangeLogEntry {
  id: string
  timestamp: string
  itemId: string
  itemLabel: string
  category: CategoryKey
  previousStatus: ItemStatus
  newStatus: ItemStatus
  previousValue: string | null
  newValue: string | null
  replyQuote: SpanOffset
}

export interface ParsingResult {
  items: BriefItem[]
  vagueTerms: VagueTerm[]
  questions: ClientQuestion[]
  rawText: string
  source?: DataSource
  isFallbackMode?: boolean
}
