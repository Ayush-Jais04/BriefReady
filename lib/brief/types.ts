export type Status = 'confirmed' | 'unclear' | 'missing' | 'conflict'

export type Risk = 'high' | 'medium' | 'low'

export type Priority = 1 | 2 | 3

export type SectionId =
  | 'deliverables'
  | 'features'
  | 'content'
  | 'timeline'
  | 'responsibilities'
  | 'done'

/** Zero-based, end-exclusive character offsets into the raw request. */
export interface SpanOffset {
  start: number
  end: number
}

export interface Citation {
  /** Verbatim text from the raw request — never paraphrased. */
  quote: string
  span: SpanOffset
}

export interface ConflictPair {
  quoteA: Citation
  quoteB: Citation
  reason: string
}

export interface BriefItem {
  id: string
  section: SectionId
  label: string
  /** Extracted value. `null` when the status is `missing`. */
  value: string | null
  status: Status
  citation: Citation | null
  conflictPair?: ConflictPair | null
  vagueTermIds: string[]
  /** Short explanation of why an item is unclear. */
  note?: string
  /** True for items that count as a deliverable on the checklist. */
  deliverable: boolean
  needsReview?: boolean
  crossCheckNote?: string
  source?: 'gemini' | 'local' | 'merged'
  citationSource?: 'initial' | 'reply'
}

export type VagueKind =
  | 'aesthetic'
  | 'scope'
  | 'usability'
  | 'time'
  | 'cost'
  | 'quantity'
  | 'hedge'
  | 'seo'
  | 'performance'

export interface VagueTerm {
  id: string
  term: string
  kind: VagueKind
  risk: Risk
  span: SpanOffset
  explanation?: string
}

export interface ClientQuestion {
  id: string
  priority: Priority
  question: string
  itemId: string | null
  vagueTermId: string | null
  /** Phrase in the request that triggered the question. `null` when nothing was mentioned. */
  trigger: Citation | null
  isConflict?: boolean
  resolvedByReply?: boolean
  includedInEmail?: boolean
}

export interface BriefSection {
  id: SectionId
  title: string
  description: string
  items: BriefItem[]
}

export interface BriefAnalysis {
  sections: BriefSection[]
  items: BriefItem[]
  vagueTerms: VagueTerm[]
  questions: ClientQuestion[]
  counts: Record<Status, number>
  source?: 'gemini' | 'local' | 'merged'
  isFallbackMode?: boolean
}
