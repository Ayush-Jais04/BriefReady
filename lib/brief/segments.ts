import type { BriefAnalysis, SpanOffset, VagueTerm } from './types'

export interface Segment extends SpanOffset {
  text: string
  itemIds: string[]
  vague: VagueTerm | null
  tone: 'confirmed' | 'unclear' | 'conflict' | null
}

/** Splits the raw text into contiguous runs that share the same highlights. */
export function buildSegments(text: string, analysis: BriefAnalysis): Segment[] {
  const cited = analysis.items.filter((i) => (i.citation || i.conflictPair) && i.status !== 'missing')
  const points = new Set<number>([0, text.length])
  for (const item of cited) {
    if (item.citation) {
      points.add(item.citation.span.start)
      points.add(item.citation.span.end)
    }
    if (item.conflictPair) {
      points.add(item.conflictPair.quoteA.span.start)
      points.add(item.conflictPair.quoteA.span.end)
      points.add(item.conflictPair.quoteB.span.start)
      points.add(item.conflictPair.quoteB.span.end)
    }
  }
  for (const v of analysis.vagueTerms) {
    points.add(v.span.start)
    points.add(v.span.end)
  }

  const sorted = [...points].filter((p) => p >= 0 && p <= text.length).sort((a, b) => a - b)
  const segments: Segment[] = []

  for (let k = 0; k < sorted.length - 1; k++) {
    const start = sorted[k]
    const end = sorted[k + 1]
    if (end <= start) continue
    const covering = cited.filter((i) => {
      const inCitation = i.citation !== null && i.citation.span.start <= start && i.citation.span.end >= end
      const inQuoteA =
        i.conflictPair != null && i.conflictPair.quoteA.span.start <= start && i.conflictPair.quoteA.span.end >= end
      const inQuoteB =
        i.conflictPair != null && i.conflictPair.quoteB.span.start <= start && i.conflictPair.quoteB.span.end >= end
      return inCitation || inQuoteA || inQuoteB
    })
    const vague = analysis.vagueTerms.find((v) => v.span.start <= start && v.span.end >= end) ?? null
    const tone = covering.some((i) => i.status === 'conflict')
      ? 'conflict'
      : covering.some((i) => i.status === 'confirmed')
        ? 'confirmed'
        : covering.length
          ? 'unclear'
          : null
    segments.push({ start, end, text: text.slice(start, end), itemIds: covering.map((i) => i.id), vague, tone })
  }

  return segments
}

export function overlaps(a: SpanOffset, b: SpanOffset): boolean {
  return a.start < b.end && a.end > b.start
}
