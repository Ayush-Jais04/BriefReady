import { SECTION_META } from '@/lib/brief/analyze'
import type {
  BriefAnalysis,
  BriefItem as StudioBriefItem,
  BriefSection,
  ClientQuestion as StudioQuestion,
  SectionId,
  Status,
  VagueKind,
  VagueTerm as StudioVagueTerm,
} from '@/lib/brief/types'
import { findExactOrClosestSpan } from '@/lib/spanValidator'
import type { BriefItem, ParsingResult } from '@/types/brief'

const SECTION_ORDER: SectionId[] = ['deliverables', 'features', 'content', 'timeline', 'responsibilities', 'done']

function mapSection(item: BriefItem): SectionId {
  const key = `${item.id} ${item.label}`.toLowerCase()
  switch (item.category) {
    case 'deliverables':
      return 'deliverables'
    case 'features':
      return 'features'
    case 'dates':
      return 'timeline'
    case 'responsibilities':
      if (/copy|text|photo|image|brand|logo/.test(key)) return 'content'
      return 'responsibilities'
    case 'constraints':
      if (/platform|cms/.test(key)) return 'features'
      if (/budget|revision|review/.test(key)) return 'timeline'
      return 'done'
    case 'vague_terms':
      return 'done'
  }
}

function inferVagueKind(phrase: string, explanation: string): VagueKind {
  const combined = `${phrase} ${explanation}`.toLowerCase()
  if (/asap|soon|quick|urgent|rush|timeline|deadline/.test(combined)) return 'time'
  if (/cheap|affordable|tight|budget|cost|price/.test(combined)) return 'cost'
  if (/few|some|several|couple|quantity/.test(combined)) return 'quantity'
  if (/user-friendly|intuitive|usable|usability|seamless/.test(combined)) return 'usability'
  if (/modern|clean|sleek|minimal|style|aesthetic/.test(combined)) return 'aesthetic'
  if (/seo/.test(combined)) return 'seo'
  if (/fast|performance|snappy/.test(combined)) return 'performance'
  if (/maybe|probably|not sure|ideally|hedge/.test(combined)) return 'hedge'
  return 'scope'
}

export function parsingResultToAnalysis(result: ParsingResult): BriefAnalysis {
  const vagueTerms: StudioVagueTerm[] = result.vagueTerms.map((v) => ({
    id: v.id,
    term: v.phrase,
    kind: inferVagueKind(v.phrase, v.explanation),
    risk: v.riskLevel,
    span: { start: v.span.start, end: v.span.end },
    explanation: v.explanation,
  }))

  const items: StudioBriefItem[] = result.items.map((item) => {
    const citation = item.citation
      ? {
          quote: item.citation.text,
          span: { start: item.citation.start, end: item.citation.end },
        }
      : null

    const vagueTermIds = citation
      ? vagueTerms
          .filter((v) => v.span.start < citation.span.end && citation.span.start < v.span.end)
          .map((v) => v.id)
      : []

    const conflictPair = item.conflictPair
      ? {
          quoteA: {
            quote: item.conflictPair.quoteA.text,
            span: { start: item.conflictPair.quoteA.start, end: item.conflictPair.quoteA.end },
          },
          quoteB: {
            quote: item.conflictPair.quoteB.text,
            span: { start: item.conflictPair.quoteB.start, end: item.conflictPair.quoteB.end },
          },
          reason: item.conflictPair.reason,
        }
      : null

    return {
      id: item.id,
      section: mapSection(item),
      label: item.label,
      value: item.value,
      status: item.status,
      citation,
      conflictPair,
      vagueTermIds,
      note: item.reasoning,
      deliverable: item.category === 'deliverables' || item.category === 'features',
      needsReview: item.needsReview,
      crossCheckNote: item.crossCheckNote,
      source: item.source,
      citationSource: item.citationSource,
    }
  })

  const questions: StudioQuestion[] = result.questions.map((q) => {
    const matchedSpan = q.triggerPhrase
      ? findExactOrClosestSpan(result.rawText, q.triggerPhrase)
      : null
    const matchedVague = vagueTerms.find(
      (v) => q.triggerPhrase && v.term.toLowerCase() === q.triggerPhrase.toLowerCase(),
    )

    return {
      id: q.id,
      priority: q.priority,
      question: q.questionText,
      itemId: null,
      vagueTermId: matchedVague?.id ?? null,
      trigger: matchedSpan
        ? { quote: matchedSpan.text, span: { start: matchedSpan.start, end: matchedSpan.end } }
        : null,
      isConflict: q.isConflict,
      resolvedByReply: q.resolvedByReply,
      includedInEmail: q.includedInEmail,
    }
  })

  questions.sort((a, b) => a.priority - b.priority || Number(Boolean(b.isConflict)) - Number(Boolean(a.isConflict)))

  const sections: BriefSection[] = SECTION_ORDER.map((id) => ({
    id,
    ...SECTION_META[id],
    items: items.filter((it) => it.section === id),
  }))

  const counts: Record<Status, number> = { confirmed: 0, unclear: 0, conflict: 0, missing: 0 }
  for (const it of items) counts[it.status] += 1

  return {
    sections,
    items,
    vagueTerms,
    questions,
    counts,
    source: result.source,
    isFallbackMode: result.isFallbackMode,
  }
}
