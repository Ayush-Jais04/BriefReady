'use client'

import { useCallback, useDeferredValue, useMemo, useState } from 'react'
import { analyzeRequest } from '@/lib/brief/analyze'
import { briefToMarkdown, questionsToEmail } from '@/lib/brief/export'
import { SAMPLES, type SampleKey } from '@/lib/brief/samples'
import { buildSegments, type Segment } from '@/lib/brief/segments'
import type { Citation, SpanOffset } from '@/lib/brief/types'
import { ActionBar } from './action-bar'
import { AppHeader } from './app-header'
import { RequestPanel } from './request-panel'
import { StudioPanel } from './studio-panel'

export type StudioTab = 'overview' | 'checklist' | 'questions'

export interface ActiveTarget {
  span: SpanOffset
  itemId: string | null
  questionId: string | null
  origin: 'request' | 'studio'
}

export function BriefStudio() {
  const [text, setText] = useState<string>(SAMPLES.bakery.text)
  const [client, setClient] = useState<string>(SAMPLES.bakery.client)
  const [tab, setTab] = useState<StudioTab>('overview')
  const [active, setActive] = useState<ActiveTarget | null>(null)
  const [checked, setChecked] = useState<Record<string, boolean>>({})
  const [excluded, setExcluded] = useState<Set<string>>(new Set())

  const deferredText = useDeferredValue(text)
  const analysis = useMemo(() => analyzeRequest(deferredText), [deferredText])
  const segments = useMemo(() => buildSegments(deferredText, analysis), [deferredText, analysis])
  const inSync = deferredText === text

  const included = analysis.questions.filter((q) => !excluded.has(q.id))
  const email = useMemo(() => questionsToEmail(included, client), [included, client])
  const markdown = useMemo(() => briefToMarkdown(analysis, client), [analysis, client])

  function reset(nextText: string, nextClient: string) {
    setText(nextText)
    setClient(nextClient)
    setActive(null)
    setChecked({})
    setExcluded(new Set())
  }

  const handleRequestActivate = useCallback(
    (seg: Segment, intent: 'hover' | 'click') => {
      const itemId =
        seg.itemIds[0] ?? (seg.vague ? analysis.items.find((i) => i.vagueTermIds.includes(seg.vague!.id))?.id : null) ?? null
      const question =
        (seg.vague && analysis.questions.find((q) => q.vagueTermId === seg.vague!.id)) ||
        (itemId && analysis.questions.find((q) => q.itemId === itemId)) ||
        null
      const span = seg.vague?.span ?? analysis.items.find((i) => i.id === itemId)?.citation?.span ?? seg
      setActive({ span, itemId, questionId: question?.id ?? null, origin: 'request' })
      if (intent === 'click' && !itemId && question) setTab('questions')
    },
    [analysis],
  )

  function handleStudioCite(citation: Citation, itemId: string | null, questionId: string | null) {
    setActive({ span: citation.span, itemId, questionId, origin: 'studio' })
  }

  const slug = (client || 'project').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <AppHeader
        onSample={(key: SampleKey) => reset(SAMPLES[key].text, SAMPLES[key].client)}
        onClear={() => reset('', '')}
      />
      <main className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2">
        <RequestPanel
          text={text}
          segments={inSync ? segments : null}
          vagueTerms={analysis.vagueTerms}
          active={active}
          onChange={setText}
          onActivate={handleRequestActivate}
        />
        <StudioPanel
          analysis={analysis}
          tab={tab}
          onTabChange={setTab}
          active={active}
          checked={checked}
          excluded={excluded}
          email={email}
          includedCount={included.length}
          onToggleCheck={(id, value) => setChecked((prev) => ({ ...prev, [id]: value }))}
          onToggleQuestion={(id, include) =>
            setExcluded((prev) => {
              const next = new Set(prev)
              if (include) next.delete(id)
              else next.add(id)
              return next
            })
          }
          onCite={handleStudioCite}
        />
      </main>
      <ActionBar
        counts={analysis.counts}
        markdown={markdown}
        email={email}
        fileName={`${slug || 'project'}-brief.md`}
        hasContent={text.trim().length > 0}
      />
    </div>
  )
}
