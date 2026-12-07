import { CornerDownLeft } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Citation } from '@/lib/brief/types'

export function CitationQuote({
  citation,
  onSelect,
  tone = 'neutral',
}: {
  citation: Citation
  onSelect: () => void
  tone?: 'neutral' | 'confirmed' | 'unclear'
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={`Show source in request: ${citation.quote}`}
      className={cn(
        'group flex w-full items-start gap-2 rounded-md border bg-background/60 px-2.5 py-1.5 text-left transition-all duration-200 hover:bg-secondary/60 focus-visible:outline-2',
        tone === 'confirmed' && 'border-confirmed/20 hover:border-confirmed/40',
        tone === 'unclear' && 'border-unclear/20 hover:border-unclear/40',
        tone === 'neutral' && 'border-border hover:border-ring',
      )}
    >
      <code className="min-w-0 flex-1 font-mono text-xs leading-5 text-foreground/85">{`"${citation.quote}"`}</code>
      <span className="flex shrink-0 items-center gap-1 font-mono text-xs leading-5 text-muted-foreground">
        {citation.span.start}–{citation.span.end}
        <CornerDownLeft className="size-3 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
      </span>
    </button>
  )
}
