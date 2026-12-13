import { Checkbox } from '@/components/ui/checkbox'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import type { BriefItem, Citation } from '@/lib/brief/types'
import { CitationQuote } from './citation-quote'
import { NeedsReviewBadge, StatusBadge } from './status-badge'

interface DeliverablesChecklistProps {
  items: BriefItem[]
  checked: Record<string, boolean>
  activeItemId: string | null
  onToggle: (id: string, value: boolean) => void
  onCite: (item: BriefItem, citation: Citation) => void
}

export function isChecked(item: BriefItem, checked: Record<string, boolean>) {
  return checked[item.id] ?? item.status === 'confirmed'
}

export function DeliverablesChecklist({ items, checked, activeItemId, onToggle, onCite }: DeliverablesChecklistProps) {
  const done = items.filter((i) => isChecked(i, checked)).length

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <div
          className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary"
          role="progressbar"
          aria-label="Deliverables ready"
          aria-valuemin={0}
          aria-valuemax={items.length}
          aria-valuenow={done}
        >
          <div
            className="h-full rounded-full bg-confirmed transition-all duration-500"
            style={{ width: items.length ? `${(done / items.length) * 100}%` : '0%' }}
          />
        </div>
        <span className="font-mono text-xs text-muted-foreground">
          {done}/{items.length} ready
        </span>
      </div>

      <ul className="flex flex-col overflow-hidden rounded-lg border border-border bg-card backdrop-blur-md">
        {items.map((item) => {
          const value = isChecked(item, checked)
          const needsAction = !value && item.status !== 'confirmed'
          const id = `check-${item.id}`
          return (
            <li
              key={item.id}
              data-item-id={item.id}
              className={cn(
                'flex items-start gap-3 border-b border-border px-4 py-3 transition-all duration-200 last:border-b-0',
                item.id === activeItemId && 'bg-secondary/50',
              )}
            >
              <Checkbox
                id={id}
                checked={value}
                onCheckedChange={(v) => onToggle(item.id, Boolean(v))}
                className="mt-0.5"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor={id}
                    className={cn(
                      'cursor-pointer text-sm font-medium',
                      value && 'text-muted-foreground line-through decoration-muted-foreground/50',
                    )}
                  >
                    {item.label}
                    {item.value && item.status !== 'missing' && (
                      <span className="font-normal text-muted-foreground"> — {item.value}</span>
                    )}
                  </label>
                  {needsAction && (
                    <span className="rounded border border-missing/30 bg-missing/10 px-1.5 text-xs font-medium text-missing">
                      Action Required
                    </span>
                  )}
                  <div className="ml-auto flex shrink-0 items-center gap-1.5">
                    {item.needsReview && (
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <span
                              tabIndex={0}
                              className="inline-flex cursor-help rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <NeedsReviewBadge />
                            </span>
                          }
                        />
                        <TooltipContent side="top" className="max-w-72">
                          <span>{item.crossCheckNote ?? 'Cross-check mismatch detected — please verify against the source text.'}</span>
                        </TooltipContent>
                      </Tooltip>
                    )}
                    <StatusBadge status={item.status} />
                  </div>
                </div>
                {item.needsReview && item.crossCheckNote && (
                  <p className="rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs leading-5 text-amber-200">
                    {item.crossCheckNote}
                  </p>
                )}
                {item.citation && !value && (
                  <CitationQuote citation={item.citation} tone="unclear" onSelect={() => onCite(item, item.citation!)} />
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
