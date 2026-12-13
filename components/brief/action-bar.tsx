'use client'

import { FileDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { Status } from '@/lib/brief/types'
import { CopyButton } from './copy-button'
import { STATUS_STYLES } from './status-badge'

interface ActionBarProps {
  counts: Record<Status, number>
  markdown: string
  email: string
  fileName: string
  hasContent: boolean
}

export function ActionBar({ counts, markdown, email, fileName, hasContent }: ActionBarProps) {
  function download() {
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown' }))
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <footer className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/80 px-5 py-3 backdrop-blur-xl">
      <p className="flex flex-wrap items-center gap-3 text-sm" aria-live="polite">
        {(['confirmed', 'unclear', 'conflict', 'missing'] as Status[]).map((s, i) => (
          <span key={s} className="flex items-center gap-1.5">
            {i > 0 && <span className="text-muted-foreground" aria-hidden="true">•</span>}
            <span className={cn('size-1.5 rounded-full', STATUS_STYLES[s].dot)} aria-hidden="true" />
            <span className="font-mono font-medium">{counts[s]}</span>
            <span className="text-muted-foreground">{STATUS_STYLES[s].label}</span>
          </span>
        ))}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton value={markdown} label="Copy Brief (.md)" disabled={!hasContent} />
        <CopyButton value={email} label="Copy Client Email" disabled={!hasContent} />
        <Button size="sm" onClick={download} disabled={!hasContent} className="gap-1.5">
          <FileDown className="size-3.5" aria-hidden="true" />
          Export Markdown
        </Button>
      </div>
    </footer>
  )
}
