import { AlertOctagon, AlertTriangle } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Risk, Status } from '@/lib/brief/types'

export const STATUS_STYLES: Record<Status, { label: string; pill: string; dot: string; text: string }> = {
  confirmed: {
    label: 'Confirmed',
    pill: 'border-confirmed/30 bg-confirmed/10 text-confirmed',
    dot: 'bg-confirmed',
    text: 'text-confirmed',
  },
  unclear: {
    label: 'Unclear',
    pill: 'border-unclear/30 bg-unclear/10 text-unclear',
    dot: 'bg-unclear',
    text: 'text-unclear',
  },
  conflict: {
    label: 'Conflict',
    pill: 'bg-orange-950/40 text-orange-400 border-orange-800/60',
    dot: 'bg-orange-400',
    text: 'text-orange-400',
  },
  missing: {
    label: 'Missing',
    pill: 'border-missing/30 bg-missing/10 text-missing',
    dot: 'bg-missing',
    text: 'text-missing',
  },
}

export function StatusBadge({ status, className }: { status: Status; className?: string }) {
  const s = STATUS_STYLES[status]
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium',
        s.pill,
        className,
      )}
    >
      {status === 'conflict' ? (
        <AlertOctagon className="size-3 text-orange-400" aria-hidden="true" />
      ) : (
        <span className={cn('size-1.5 rounded-full', s.dot)} aria-hidden="true" />
      )}
      {s.label}
    </span>
  )
}

const RISK_STYLES: Record<Risk, string> = {
  high: 'border-missing/40 bg-missing/10 text-missing',
  medium: 'border-unclear/40 bg-unclear/10 text-unclear',
  low: 'border-border bg-secondary text-muted-foreground',
}

export function RiskTag({ risk, className }: { risk: Risk; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded border px-1 font-sans text-xs font-semibold uppercase leading-4 tracking-wide',
        RISK_STYLES[risk],
        className,
      )}
    >
      {risk}
    </span>
  )
}

export function NeedsReviewBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-300',
        className,
      )}
    >
      <AlertTriangle className="size-3 text-amber-400" aria-hidden="true" />
      Needs Review
    </span>
  )
}
