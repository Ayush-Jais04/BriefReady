import { ArrowRight, History } from 'lucide-react'
import type { ChangeLogEntry } from '@/types/brief'
import { StatusBadge } from './status-badge'

const CATEGORY_LABEL: Record<ChangeLogEntry['category'], string> = {
  deliverables: 'Deliverables',
  features: 'Features',
  constraints: 'Constraints',
  dates: 'Dates & Timeline',
  responsibilities: 'Responsibilities',
  vague_terms: 'Vague Terms',
}

export function ChangeLog({ entries }: { entries: ChangeLogEntry[] }) {
  if (entries.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border px-6 py-12 text-center">
        <History className="size-5 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">
          No changes yet. Paste a client reply to firm up Missing or Unclear items.
        </p>
      </div>
    )
  }

  return (
    <ol className="flex flex-col gap-3">
      {entries.map((entry) => (
        <li
          key={entry.id}
          className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3.5 backdrop-blur-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="text-sm font-semibold">{entry.itemLabel}</span>
              <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                {CATEGORY_LABEL[entry.category]}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <StatusBadge status={entry.previousStatus} />
              <ArrowRight className="size-3 text-muted-foreground" aria-hidden="true" />
              <StatusBadge status={entry.newStatus} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-md border border-border/70 bg-background/50 px-2.5 py-1.5 text-xs">
            <span className="italic text-muted-foreground">
              {entry.previousValue ?? 'To be confirmed'}
            </span>
            <ArrowRight className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="font-medium text-foreground">
              {entry.newValue ?? 'To be confirmed'}
            </span>
          </div>

          <div className="flex items-start justify-between gap-2 rounded-md border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-1.5">
            <code className="min-w-0 flex-1 font-mono text-xs leading-5 text-foreground/90">
              {`"${entry.replyQuote.text}"`}
            </code>
            <span className="shrink-0 font-mono text-xs leading-5 text-muted-foreground">
              {entry.replyQuote.start}–{entry.replyQuote.end}
            </span>
          </div>
        </li>
      ))}
    </ol>
  )
}
