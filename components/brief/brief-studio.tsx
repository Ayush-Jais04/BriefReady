'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import { parsingResultToAnalysis } from '@/lib/brief/adapter'
import { briefToMarkdown, questionsToEmail } from '@/lib/brief/export'
import { SAMPLES, type SampleKey } from '@/lib/brief/samples'
import { buildSegments, type Segment } from '@/lib/brief/segments'
import type { Citation, SpanOffset } from '@/lib/brief/types'
import { useBriefStore } from '@/store/useBriefStore'
import { ActionBar } from './action-bar'
import { AppHeader } from './app-header'
import { RequestPanel } from './request-panel'
import { StudioPanel } from './studio-panel'

export type StudioTab = 'overview' | 'checklist' | 'questions' | 'changelog'

export interface ActiveTarget {
  span: SpanOffset
  itemId: string | null
  questionId: string | null
  origin: 'request' | 'studio'
}

const DEBOUNCE_MS = 450

export function BriefStudio() {
  const [text, setText] = useState<string>(SAMPLES.bakery.text)
  const [client, setClient] = useState<string>(SAMPLES.bakery.client)
  const [tab, setTab] = useState<StudioTab>('overview')
  const [active, setActive] = useState<ActiveTarget | null>(null)
  const [checked, setChecked] = useState<Record<string, boolean>>({})

  const storeRawText = useBriefStore((s) => s.rawText)
  const items = useBriefStore((s) => s.items)
  const vagueTerms = useBriefStore((s) => s.vagueTerms)
  const questions = useBriefStore((s) => s.questions)
  const source = useBriefStore((s) => s.source)
  const isFallbackMode = useBriefStore((s) => s.isFallbackMode)
  const fallbackBannerDismissed = useBriefStore((s) => s.fallbackBannerDismissed)
  const isParsing = useBriefStore((s) => s.isParsing)
  const changeLog = useBriefStore((s) => s.changeLog)
  const isMerging = useBriefStore((s) => s.isMerging)
  const mergeError = useBriefStore((s) => s.mergeError)
  const parseRawText = useBriefStore((s) => s.parseRawText)
  const mergeClientReply = useBriefStore((s) => s.mergeClientReply)
  const toggleQuestionEmail = useBriefStore((s) => s.toggleQuestionEmail)
  const dismissFallbackBanner = useBriefStore((s) => s.dismissFallbackBanner)
  const resetWorkspace = useBriefStore((s) => s.resetWorkspace)

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const initializedRef = useRef(false)

  useEffect(() => {
    if (initializedRef.current) return
    initializedRef.current = true
    void parseRawText(SAMPLES.bakery.text)
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [parseRawText])

  const inSync = storeRawText === text

  const analysis = useMemo(
    () =>
      parsingResultToAnalysis({
        rawText: inSync ? storeRawText : text,
        items: inSync ? items : [],
        vagueTerms: inSync ? vagueTerms : [],
        questions: inSync ? questions : [],
        source,
        isFallbackMode,
      }),
    [inSync, storeRawText, text, items, vagueTerms, questions, source, isFallbackMode],
  )

  const segments = useMemo(
    () => (inSync ? buildSegments(storeRawText, analysis) : null),
    [inSync, storeRawText, analysis],
  )

  const excluded = useMemo(
    () => new Set(analysis.questions.filter((q) => q.includedInEmail === false).map((q) => q.id)),
    [analysis.questions],
  )
  const included = analysis.questions.filter((q) => !excluded.has(q.id))
  const email = useMemo(() => questionsToEmail(included, client), [included, client])
  const markdown = useMemo(() => briefToMarkdown(analysis, client, changeLog), [analysis, client, changeLog])

  function reset(nextText: string, nextClient: string) {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current)
      debounceRef.current = null
    }
    setText(nextText)
    setClient(nextClient)
    setActive(null)
    setChecked({})
    if (nextText.trim().length === 0) {
      resetWorkspace()
    } else {
      void parseRawText(nextText)
    }
  }

  function handleTextChange(nextText: string) {
    setText(nextText)
    setActive(null)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    if (nextText.trim().length === 0) {
      resetWorkspace()
      return
    }
    debounceRef.current = setTimeout(() => {
      void parseRawText(nextText)
    }, DEBOUNCE_MS)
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
      {isFallbackMode && !fallbackBannerDismissed && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-5 py-2.5 text-xs text-amber-200"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span>
              AI service unavailable — showing deterministic rule-based results for dates, budgets, page counts, and vague terms.
            </span>
          </div>
          <button
            type="button"
            onClick={dismissFallbackBanner}
            aria-label="Dismiss fallback notice"
            className="rounded p-1 text-amber-200/80 transition-colors hover:bg-amber-500/20 hover:text-amber-100"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
      <main className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2">
        <RequestPanel
          text={text}
          segments={segments}
          vagueTerms={analysis.vagueTerms}
          active={active}
          isParsing={isParsing}
          onChange={handleTextChange}
          onActivate={handleRequestActivate}
        />
        <StudioPanel
          analysis={analysis}
          changeLog={changeLog}
          isMerging={isMerging}
          mergeError={mergeError}
          tab={tab}
          onTabChange={setTab}
          active={active}
          checked={checked}
          excluded={excluded}
          email={email}
          includedCount={included.length}
          onToggleCheck={(id, value) => setChecked((prev) => ({ ...prev, [id]: value }))}
          onToggleQuestion={(id, include) => {
            const currentIncluded = !excluded.has(id)
            if (currentIncluded !== include) {
              toggleQuestionEmail(id)
            }
          }}
          onCite={handleStudioCite}
          onMergeReply={mergeClientReply}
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
