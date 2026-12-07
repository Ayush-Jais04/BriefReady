import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { BriefItem, BriefSection, Citation } from '@/lib/brief/types'
import { CitationQuote } from './citation-quote'
import { STATUS_STYLES, StatusBadge } from './status-badge'

interface BriefOverviewProps {
  sections: BriefSection[]
  activeItemId: string | null
  onCite: (item: BriefItem, citation: Citation) => void
}

export function BriefOverview({ sections, activeItemId, onCite }: BriefOverviewProps) {
  return (
    <div className="flex flex-col gap-3">
      {sections.map((section) => {
        const open = section.items.filter((i) => i.status !== 'confirmed').length
        return (
          <details key={section.id} open className="group rounded-lg border border-border bg-card backdrop-blur-md">
            <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
              <div className="flex min-w-0 flex-1 flex-col">
                <h3 className="text-sm font-semibold">{section.title}</h3>
                <p className="truncate text-xs text-muted-foreground">{section.description}</p>
              </div>
              <span className="font-mono text-xs text-muted-foreground">
                {section.items.length - open}/{section.items.length}
              </span>
              <ChevronDown
                className="size-4 text-muted-foreground transition-transform duration-200 group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <ul className="flex flex-col border-t border-border">
              {section.items.map((item) => (
                <BriefItemRow key={item.id} item={item} active={item.id === activeItemId} onCite={onCite} />
              ))}
            </ul>
          </details>
        )
      })}
    </div>
  )
}

function BriefItemRow({
  item,
  active,
  onCite,
}: {
  item: BriefItem
  active: boolean
  onCite: BriefOverviewProps['onCite']
}) {
  return (
    <li
      data-item-id={item.id}
      className={cn(
        'flex scroll-mt-4 flex-col gap-2 border-b border-border px-4 py-3 transition-all duration-200 last:border-b-0',
        active && 'bg-secondary/50 shadow-[inset_2px_0_0] shadow-ring',
        active && item.status === 'confirmed' && 'shadow-confirmed',
        active && item.status === 'unclear' && 'shadow-unclear',
        active && item.status === 'missing' && 'shadow-missing',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{item.label}</span>
          {item.status === 'missing' ? (
            <span className={cn('text-sm italic', STATUS_STYLES.missing.text, 'opacity-80')}>To be confirmed</span>
          ) : (
            <span className="text-pretty text-sm font-medium">{item.value}</span>
          )}
        </div>
        <StatusBadge status={item.status} />
      </div>
      {item.status === 'unclear' && item.note && <p className="text-xs leading-5 text-unclear/90">{item.note}</p>}
      {item.citation && (
        <CitationQuote
          citation={item.citation}
          tone={item.status === 'confirmed' ? 'confirmed' : 'unclear'}
          onSelect={() => onCite(item, item.citation!)}
        />
      )}
      {item.status === 'missing' && (
        <p className="text-xs leading-5 text-muted-foreground">Not mentioned in the request — no value assumed.</p>
      )}
    </li>
  )
}
