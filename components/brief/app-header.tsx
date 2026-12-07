import { FileCheck2, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { SampleKey } from '@/lib/brief/samples'

export function AppHeader({ onSample, onClear }: { onSample: (key: SampleKey) => void; onClear: () => void }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background/80 px-5 py-3 backdrop-blur-md">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-md border border-confirmed/30 bg-confirmed/10">
            <FileCheck2 className="size-4 text-confirmed" aria-hidden="true" />
          </span>
          <span className="text-base font-semibold tracking-tight">BriefReady</span>
        </div>
        <span className="hidden rounded-full border border-confirmed/20 bg-confirmed/10 px-2 py-0.5 text-xs font-medium text-confirmed sm:inline">
          No-Assumption Engine
        </span>
      </div>
      <nav aria-label="Sample requests" className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => onSample('bakery')}>
          Try Bakery Sample
        </Button>
        <Button size="sm" variant="outline" onClick={() => onSample('ecommerce')}>
          Try E-commerce Sample
        </Button>
        <Button size="sm" variant="ghost" onClick={onClear} className="gap-1.5 text-muted-foreground">
          <RotateCcw className="size-3.5" aria-hidden="true" />
          Clear Workspace
        </Button>
      </nav>
    </header>
  )
}
