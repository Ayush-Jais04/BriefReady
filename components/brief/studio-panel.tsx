'use client'

import { useEffect, useRef } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { BriefAnalysis, BriefItem, Citation, ClientQuestion } from '@/lib/brief/types'
import type { ChangeLogEntry } from '@/types/brief'
import { BriefOverview } from './brief-overview'
import { ChangeLog } from './change-log'
import { ClientQuestions } from './client-questions'
import { DeliverablesChecklist } from './deliverables-checklist'
import { EmailDialog } from './email-dialog'
import { ReplyDialog } from './reply-dialog'
import type { ActiveTarget, StudioTab } from './brief-studio'

interface StudioPanelProps {
  analysis: BriefAnalysis
  changeLog: ChangeLogEntry[]
  isMerging: boolean
  mergeError: string | null
  tab: StudioTab
  onTabChange: (tab: StudioTab) => void
  active: ActiveTarget | null
  checked: Record<string, boolean>
  excluded: Set<string>
  email: string
  includedCount: number
  onToggleCheck: (id: string, value: boolean) => void
  onToggleQuestion: (id: string, include: boolean) => void
  onCite: (citation: Citation, itemId: string | null, questionId: string | null) => void
  onMergeReply: (replyText: string) => Promise<void>
}

function CountBadge({ value }: { value: number }) {
  return (
    <span className="rounded bg-secondary px-1.5 font-mono text-xs leading-5 text-muted-foreground">{value}</span>
  )
}

export function StudioPanel(props: StudioPanelProps) {
  const { analysis, tab, onTabChange, active, checked, excluded, email, includedCount } = props
  const scrollRef = useRef<HTMLDivElement>(null)
  const deliverables = analysis.items.filter((i) => i.deliverable)

  useEffect(() => {
    if (!active || active.origin !== 'request') return
    const frame = requestAnimationFrame(() => {
      const root = scrollRef.current
      if (!root) return
      const selector =
        tab === 'questions' && active.questionId
          ? `[data-question-id="${active.questionId}"]`
          : active.itemId
            ? `[data-item-id="${active.itemId}"]`
            : null
      if (!selector) return
      root.querySelector<HTMLElement>(selector)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [active, tab])

  const onItemCite = (item: BriefItem, c: Citation) => props.onCite(c, item.id, null)
  const onQuestionCite = (q: ClientQuestion, c: Citation) => props.onCite(c, q.itemId, q.id)

  return (
    <section aria-labelledby="studio-heading" className="flex min-h-0 flex-col">
      <Tabs
        value={tab}
        onValueChange={(v) => onTabChange(v as StudioTab)}
        className="flex min-h-0 flex-1 flex-col gap-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
          <h2 id="studio-heading" className="sr-only">
            Analysis and Brief Studio
          </h2>
          <TabsList className="h-8 bg-muted">
            <TabsTrigger value="overview" className="gap-1.5 text-xs">
              Brief Overview <CountBadge value={analysis.items.length} />
            </TabsTrigger>
            <TabsTrigger value="checklist" className="gap-1.5 text-xs">
              Deliverables <CountBadge value={deliverables.length} />
            </TabsTrigger>
            <TabsTrigger value="questions" className="gap-1.5 text-xs">
              Client Q&amp;A <CountBadge value={analysis.questions.length} />
            </TabsTrigger>
            <TabsTrigger value="changelog" className="gap-1.5 text-xs">
              Change Log <CountBadge value={props.changeLog.length} />
            </TabsTrigger>
          </TabsList>
          <div className="flex flex-wrap items-center gap-2">
            <ReplyDialog
              disabled={analysis.items.length === 0}
              isMerging={props.isMerging}
              mergeError={props.mergeError}
              onMerge={props.onMergeReply}
            />
            {tab === 'questions' && analysis.questions.length > 0 && (
              <EmailDialog email={email} count={includedCount} />
            )}
          </div>
        </div>

        <div ref={scrollRef} className="thin-scroll min-h-80 flex-1 overflow-y-auto p-5">
          <TabsContent value="overview">
            <BriefOverview sections={analysis.sections} activeItemId={active?.itemId ?? null} onCite={onItemCite} />
          </TabsContent>
          <TabsContent value="checklist">
            <DeliverablesChecklist
              items={deliverables}
              checked={checked}
              activeItemId={active?.itemId ?? null}
              onToggle={props.onToggleCheck}
              onCite={onItemCite}
            />
          </TabsContent>
          <TabsContent value="questions">
            <ClientQuestions
              questions={analysis.questions}
              isEmpty={analysis.items.length === 0}
              excluded={excluded}
              activeQuestionId={active?.questionId ?? null}
              onToggle={props.onToggleQuestion}
              onCite={onQuestionCite}
            />
          </TabsContent>
          <TabsContent value="changelog">
            <ChangeLog entries={props.changeLog} />
          </TabsContent>
        </div>
      </Tabs>
    </section>
  )
}
