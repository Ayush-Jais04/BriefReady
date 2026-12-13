'use client'

import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Eye, PencilLine } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { VAGUE_REASON } from '@/lib/brief/lexicon'
import { overlaps, type Segment } from '@/lib/brief/segments'
import type { SpanOffset, VagueTerm } from '@/lib/brief/types'
import { RiskTag } from './status-badge'
import type { ActiveTarget } from './brief-studio'

type Mode = 'review' | 'edit'

interface RequestPanelProps {
  text: string
  segments: Segment[] | null
  vagueTerms: VagueTerm[]
  active: ActiveTarget | null
  isParsing?: boolean
  onChange: (text: string) => void
  onActivate: (segment: Segment, intent: 'hover' | 'click') => void
}

const SURFACE = 'font-mono text-sm leading-7 whitespace-pre-wrap break-words p-5'

function segmentClass(seg: Segment, isActive: boolean) {
  return cn(
    'rounded-sm bg-transparent text-inherit transition-all duration-200',
    seg.tone === 'conflict' && 'bg-orange-500/20 border-b-2 border-orange-400 text-orange-100',
    seg.tone !== 'conflict' && seg.vague && 'bg-unclear/20 text-unclear',
    seg.tone !== 'conflict' &&
      !seg.vague &&
      seg.tone === 'confirmed' &&
      'bg-confirmed/15 underline decoration-confirmed/60 underline-offset-4',
    seg.tone !== 'conflict' &&
      !seg.vague &&
      seg.tone === 'unclear' &&
      'underline decoration-unclear/50 decoration-dashed underline-offset-4',
    isActive && seg.tone === 'conflict' && 'bg-orange-500/35 shadow-[0_0_14px_2px] shadow-orange-500/30',
    isActive && seg.tone === 'confirmed' && !seg.vague && 'bg-confirmed/30 shadow-[0_0_14px_2px] shadow-confirmed/30',
    isActive && seg.tone !== 'conflict' && (seg.vague || seg.tone === 'unclear') && 'bg-unclear/30 shadow-[0_0_14px_2px] shadow-unclear/30',
  )
}

function isHighlighted(seg: Segment) {
  return seg.tone !== null || seg.vague !== null
}

export function RequestPanel({ text, segments, vagueTerms, active, isParsing = false, onChange, onActivate }: RequestPanelProps) {
  const [mode, setMode] = useState<Mode>('review')
  const effectiveMode: Mode = text.trim() ? mode : 'edit'
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const reviewRef = useRef<HTMLDivElement>(null)

  const words = text.trim() ? text.trim().split(/\s+/).length : 0
  const highRisk = vagueTerms.filter((v) => v.risk === 'high').length
  const activeSpan: SpanOffset | null = active?.span ?? null

  useEffect(() => {
    if (!active || active.origin !== 'studio') return
    const container = effectiveMode === 'edit' ? overlayRef.current : reviewRef.current
    const el = container?.querySelector<HTMLElement>(`[data-seg-start="${active.span.start}"]`)
    const scroller = effectiveMode === 'edit' ? textareaRef.current : reviewRef.current
    if (!el || !scroller) return
    const top = Math.max(0, el.offsetTop - scroller.clientHeight / 3)
    scroller.scrollTo({ top, behavior: 'smooth' })
    if (effectiveMode === 'edit') {
      textareaRef.current?.focus({ preventScroll: true })
      textareaRef.current?.setSelectionRange(active.span.start, active.span.end)
    }
  }, [active, effectiveMode])

  function handleCaret() {
    const ta = textareaRef.current
    if (!ta || !segments) return
    const pos = ta.selectionStart
    const seg = segments.find((s) => isHighlighted(s) && s.start <= pos && s.end >= pos)
    if (seg) onActivate(seg, 'click')
  }

  function renderSegments(interactive: boolean) {
    if (!segments) return text
    return segments.map((seg) => {
      if (!isHighlighted(seg)) {
        return <span key={seg.start}>{seg.text}</span>
      }
      const isActive = activeSpan !== null && overlaps(seg, activeSpan)
      const showTag = interactive && seg.vague && seg.end === seg.vague.span.end
      if (!interactive) {
        return (
          <mark key={seg.start} data-seg-start={seg.start} className={cn('text-foreground', segmentClass(seg, isActive))}>
            {seg.text}
          </mark>
        )
      }
      // A <span role="button"> is used because native <button> elements render as atomic
      // inline-blocks and cannot wrap mid-text, which breaks multi-line highlighted quotes.
      const button = (
        <span
          role="button"
          tabIndex={0}
          data-seg-start={seg.start}
          onMouseEnter={() => onActivate(seg, 'hover')}
          onFocus={() => onActivate(seg, 'hover')}
          onClick={() => onActivate(seg, 'click')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onActivate(seg, 'click')
            }
          }}
          className={cn(
            'cursor-pointer box-decoration-clone outline-none focus-visible:ring-2 focus-visible:ring-ring',
            segmentClass(seg, isActive),
          )}
        >
          {seg.text}
        </span>
      )
      if (!seg.vague) return <span key={seg.start}>{button}</span>
      return (
        <span key={seg.start}>
          <Tooltip>
            <TooltipTrigger render={button} />
            <TooltipContent side="top" className="max-w-64 flex-col items-start gap-1">
              <span className="font-semibold">
                {`"${seg.vague.term}"`} · {seg.vague.risk} risk
              </span>
              <span className="opacity-80">{seg.vague.explanation ?? VAGUE_REASON[seg.vague.kind]}</span>
            </TooltipContent>
          </Tooltip>
          {showTag && <RiskTag risk={seg.vague.risk} className="mx-1 align-middle" />}
        </span>
      )
    })
  }

  return (
    <section aria-labelledby="request-heading" className="flex min-h-0 flex-col border-border lg:border-r">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
        <div className="flex min-w-0 flex-col">
          <h2 id="request-heading" className="text-sm font-semibold">
            Raw Request Input
          </h2>
          <p className="font-mono text-xs text-muted-foreground">
            {text.length.toLocaleString()} chars · {words.toLocaleString()} words
            {isParsing && <span className="ml-2 text-amber-300">· Analyzing…</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {vagueTerms.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-unclear/30 bg-unclear/10 px-2 py-0.5 text-xs font-medium text-unclear">
              <AlertTriangle className="size-3" aria-hidden="true" />
              {vagueTerms.length} Vague {vagueTerms.length === 1 ? 'Term' : 'Terms'} Flagged
              {highRisk > 0 && <span className="text-missing">· {highRisk} high</span>}
            </span>
          )}
          <div role="radiogroup" aria-label="Input mode" className="flex rounded-md border border-border bg-muted p-0.5">
            {(
              [
                ['review', 'Review', Eye],
                ['edit', 'Edit', PencilLine],
              ] as const
            ).map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={effectiveMode === value}
                disabled={value === 'review' && !text.trim()}
                onClick={() => setMode(value)}
                className={cn(
                  'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-muted-foreground transition-all duration-200 disabled:opacity-40',
                  effectiveMode === value && 'bg-secondary text-foreground',
                )}
              >
                <Icon className="size-3" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="relative min-h-80 flex-1">
        {effectiveMode === 'edit' ? (
          <>
            <div
              ref={overlayRef}
              aria-hidden="true"
              className={cn(SURFACE, 'thin-scroll pointer-events-none absolute inset-0 overflow-y-scroll text-foreground')}
            >
              {renderSegments(false)}
              {'\n '}
            </div>
            <label htmlFor="raw-request" className="sr-only">
              Client request text
            </label>
            <textarea
              id="raw-request"
              ref={textareaRef}
              value={text}
              spellCheck={false}
              placeholder="Paste a client email, Slack message, or call notes…"
              onChange={(e) => onChange(e.target.value)}
              onScroll={(e) => {
                if (overlayRef.current) overlayRef.current.scrollTop = e.currentTarget.scrollTop
              }}
              onClick={handleCaret}
              className={cn(
                SURFACE,
                'thin-scroll absolute inset-0 size-full resize-none overflow-y-scroll bg-transparent text-transparent caret-foreground outline-none selection:bg-ring/40 placeholder:text-muted-foreground',
              )}
            />
          </>
        ) : (
          <div
            ref={reviewRef}
            className={cn(SURFACE, 'thin-scroll absolute inset-0 overflow-y-auto text-foreground/90')}
            onDoubleClick={() => setMode('edit')}
          >
            {renderSegments(true)}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-5 py-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-sm bg-confirmed/40" aria-hidden="true" /> Confirmed quote
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-sm bg-unclear/40" aria-hidden="true" /> Vague phrase
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0 w-3 border-b border-dashed border-unclear" aria-hidden="true" /> Unclear context
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-sm border-b-2 border-orange-400 bg-orange-500/20" aria-hidden="true" /> Conflict
        </span>
        <span className="ml-auto hidden sm:inline">
          {effectiveMode === 'review' ? 'Hover or click a highlight · Double-click to edit' : 'Click a highlight to trace it'}
        </span>
      </div>
    </section>
  )
}
