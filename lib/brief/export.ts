import type { ChangeLogEntry, ItemStatus } from '@/types/brief'
import type { BriefAnalysis, ClientQuestion, Priority, Status } from './types'

export const PRIORITY_META: Record<Priority, { label: string; description: string }> = {
  1: { label: 'Scope Blocker', description: 'Work cannot be estimated until answered' },
  2: { label: 'Cost Driver', description: 'Changes price, effort, or schedule' },
  3: { label: 'Quality Definition', description: 'Defines what "good" and "done" mean' },
}

const STATUS_LABEL: Record<Status, string> = {
  confirmed: 'Confirmed',
  unclear: 'Unclear',
  conflict: 'Conflict',
  missing: 'Missing',
}

export function briefToMarkdown(
  analysis: BriefAnalysis,
  clientName: string,
  changeLog: ChangeLogEntry[] = [],
): string {
  const { counts } = analysis
  const lines: string[] = [
    `# Project Brief${clientName ? ` — ${clientName}` : ''}`,
    '',
    `> ${counts.confirmed} confirmed · ${counts.unclear} unclear · ${counts.conflict} conflict · ${counts.missing} missing. Every value below is cited verbatim from the client request; nothing is assumed.`,
    '',
  ]

  const conflicts = analysis.items.filter((i) => i.status === 'conflict')
  if (conflicts.length > 0) {
    lines.push('## Detected Conflicts', '')
    lines.push('> **Scope Blocker:** Contradictory requirements detected — resolve before quoting:', '')
    for (const item of conflicts) {
      lines.push(`- **${item.label}:** ${item.value ?? 'Contradictory requirements'}`)
      if (item.conflictPair) {
        lines.push(`  - Quote A: "${item.conflictPair.quoteA.quote}" (chars ${item.conflictPair.quoteA.span.start}–${item.conflictPair.quoteA.span.end})`)
        lines.push(`  - Quote B: "${item.conflictPair.quoteB.quote}" (chars ${item.conflictPair.quoteB.span.start}–${item.conflictPair.quoteB.span.end})`)
        lines.push(`  - Reason: ${item.conflictPair.reason}`)
      }
    }
    lines.push('')
  }

  for (const section of analysis.sections) {
    lines.push(`## ${section.title}`, '')
    for (const item of section.items) {
      const value = item.status === 'missing' ? '_To be confirmed_' : item.value
      lines.push(`- **${item.label}:** ${value} \`[${STATUS_LABEL[item.status]}]\``)
      if (item.status === 'conflict' && item.conflictPair) {
        lines.push(`  - Quote A: "${item.conflictPair.quoteA.quote}" (chars ${item.conflictPair.quoteA.span.start}–${item.conflictPair.quoteA.span.end})`)
        lines.push(`  - Quote B: "${item.conflictPair.quoteB.quote}" (chars ${item.conflictPair.quoteB.span.start}–${item.conflictPair.quoteB.span.end})`)
        lines.push(`  - Reason: ${item.conflictPair.reason}`)
      } else if (item.citation) {
        lines.push(`  - Source: "${item.citation.quote}" (chars ${item.citation.span.start}–${item.citation.span.end})`)
      }
      if (item.note && item.status === 'unclear') lines.push(`  - Note: ${item.note}`)
      if (item.needsReview && item.crossCheckNote) lines.push(`  - Needs Review: ${item.crossCheckNote}`)
    }
    lines.push('')
  }

  if (analysis.questions.length) {
    lines.push('## Open Questions', '')
    for (const p of [1, 2, 3] as Priority[]) {
      const group = analysis.questions.filter((q) => q.priority === p)
      if (!group.length) continue
      lines.push(`### Priority ${p}: ${PRIORITY_META[p].label}`, '')
      group.forEach((q, i) => {
        lines.push(`${i + 1}. ${q.question}`)
        if (q.trigger) lines.push(`   - Trigger: "${q.trigger.quote}"`)
      })
      lines.push('')
    }
  }

  if (Array.isArray(changeLog) && changeLog.length > 0) {
    const statusMap: Record<ItemStatus, string> = {
      confirmed: 'Confirmed',
      unclear: 'Unclear',
      conflict: 'Conflict',
      missing: 'Missing',
    }
    lines.push('## Change Log (Client Replies)', '')
    lines.push(
      '| Field | Status Change | New Value | Supporting Reply Quote |',
      '| --- | --- | --- | --- |',
    )
    for (const entry of changeLog) {
      const label = entry.itemLabel.replace(/\|/g, '\\|')
      const transition = `${statusMap[entry.previousStatus]} → ${statusMap[entry.newStatus]}`
      const newValue = (entry.newValue ?? '_To be confirmed_').replace(/\|/g, '\\|')
      const quote = entry.replyQuote.text.replace(/\r?\n+/g, ' ').replace(/\|/g, '\\|').trim()
      lines.push(`| ${label} | ${transition} | ${newValue} | "${quote}" |`)
    }
    lines.push('')
  }

  return lines.join('\n').trimEnd() + '\n'
}

export function questionsToEmail(questions: ClientQuestion[], clientName: string): string {
  const greeting = clientName ? `Hi ${clientName} team,` : 'Hi there,'
  if (!questions.length) {
    return `${greeting}\n\nThanks for the detailed request — everything we need is confirmed. We'll follow up shortly with a proposal.\n\nBest regards,`
  }

  const body: string[] = [
    greeting,
    '',
    'Thanks for sending over the project details. Before we put together a timeline and quote, we want to make sure we build exactly what you have in mind — not what we guess you mean. Could you help us with a few questions?',
    '',
  ]

  let n = 1
  for (const p of [1, 2, 3] as Priority[]) {
    const group = questions.filter((q) => q.priority === p)
    if (!group.length) continue
    body.push(`${PRIORITY_META[p].label}s`)
    for (const q of [...group].sort((a, b) => Number(Boolean(b.isConflict)) - Number(Boolean(a.isConflict)))) {
      const prefix = q.isConflict ? '[Conflict] ' : ''
      body.push(`${n}. ${prefix}${q.question}`)
      n++
    }
    body.push('')
  }

  body.push(
    'Short answers are perfectly fine — even "not sure yet" helps us plan. Once we hear back, we\'ll send a written brief for your sign-off.',
    '',
    'Best regards,',
  )
  return body.join('\n')
}
