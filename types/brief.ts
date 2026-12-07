export type ItemStatus = 'confirmed' | 'unclear' | 'missing'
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

export interface BriefItem {
  id: string
  category: CategoryKey
  label: string
  /** `null` means the field was not stated and should render as "To be confirmed". */
  value: string | null
  status: ItemStatus
  /** Required for `confirmed` and `unclear`. Absent only when `status` is `missing`. */
  citation: SpanOffset | null
  riskLevel?: RiskLevel | null
  reasoning?: string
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
}

export interface ParsingResult {
  items: BriefItem[]
  vagueTerms: VagueTerm[]
  questions: ClientQuestion[]
  rawText: string
}
