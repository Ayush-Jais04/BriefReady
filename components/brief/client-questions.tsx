import { AlertOctagon, HelpCircle } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { PRIORITY_META } from '@/lib/brief/export'
import type { Citation, ClientQuestion, Priority } from '@/lib/brief/types'
import { CitationQuote } from './citation-quote'

const PRIORITY_TONE: Record<Priority, string> = {
  1: 'border-missing/30 bg-missing/10 text-missing',
  2: 'border-unclear/30 bg-unclear/10 text-unclear',
  3: 'border-border bg-secondary text-muted-foreground',
}

interface ClientQuestionsProps {
  questions: ClientQuestion[]
  excluded: Set<string>
  activeQuestionId: string | null
  onToggle: (id: string, include: boolean) => void
  onCite: (question: ClientQuestion, citation: Citation) => void
  isEmpty?: boolean
}

export function ClientQuestions({
  questions,
  excluded,
  activeQuestionId,
  onToggle,
  onCite,
  isEmpty = false,
}: ClientQuestionsProps) {
  if (!questions.length) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border px-6 py-12 text-center">
        <HelpCircle className="size-5 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">
            {isEmpty
              ? 'Paste a client request to generate clarifying questions.'
              : 'No open questions — every brief field is confirmed.'}
          </p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      {([1, 2, 3] as Priority[]).map((p) => {
        const group = questions
          .filter((q) => q.priority === p)
          .sort((a, b) => Number(Boolean(b.isConflict)) - Number(Boolean(a.isConflict)))
        if (!group.length) return null
        return (
          <section key={p} aria-labelledby={`priority-${p}`} className="flex flex-col gap-2">
            <div className="flex items-baseline gap-2">
              <h3 id={`priority-${p}`} className="flex items-center gap-2 text-sm font-semibold">
                <span className={cn('rounded border px-1.5 font-mono text-xs', PRIORITY_TONE[p])}>P{p}</span>
                {PRIORITY_META[p].label}
              </h3>
              <span className="text-xs text-muted-foreground">{PRIORITY_META[p].description}</span>
            </div>
            <ul className="flex flex-col gap-2">
              {group.map((q) => {
                const included = !excluded.has(q.id)
                const switchId = `include-${q.id}`
                return (
                  <li
                    key={q.id}
                    data-question-id={q.id}
                    className={cn(
                      'flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3.5 backdrop-blur-md transition-all duration-200',
                      !included && 'opacity-50',
                      q.id === activeQuestionId && 'border-ring bg-secondary/50',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-pretty text-sm leading-6">{q.question}</p>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {q.resolvedByReply && (
                          <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-300/90">
                            Resolved via Reply
                          </span>
                        )}
                        {q.isConflict && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-orange-800/60 bg-orange-950/40 px-2 py-0.5 text-xs font-medium text-orange-400">
                            <AlertOctagon className="size-3 text-orange-400" aria-hidden="true" />
                            Conflict
                          </span>
                        )}
                      </div>
                    </div>
                    {q.trigger ? (
                      <CitationQuote citation={q.trigger} onSelect={() => onCite(q, q.trigger!)} />
                    ) : (
                      <p className="font-mono text-xs text-muted-foreground">Trigger: not mentioned in request</p>
                    )}
                    <div className="flex items-center justify-end gap-2">
                      <label htmlFor={switchId} className="cursor-pointer text-xs text-muted-foreground">
                        Include in Email
                      </label>
                      <Switch id={switchId} checked={included} onCheckedChange={(v) => onToggle(q.id, Boolean(v))} />
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
