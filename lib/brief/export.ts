import type { BriefAnalysis, ClientQuestion, Priority, Status } from './types'

export const PRIORITY_META: Record<Priority, { label: string; description: string }> = {
  1: { label: 'Scope Blocker', description: 'Work cannot be estimated until answered' },
  2: { label: 'Cost Driver', description: 'Changes price, effort, or schedule' },
  3: { label: 'Quality Definition', description: 'Defines what "good" and "done" mean' },
}

const STATUS_LABEL: Record<Status, string> = {
  confirmed: 'Confirmed',
  unclear: 'Unclear',
  missing: 'Missing',
}

export function briefToMarkdown(analysis: BriefAnalysis, clientName: string): string {
  const { counts } = analysis
  const lines: string[] = [
    `# Project Brief${clientName ? ` — ${clientName}` : ''}`,
    '',
    `> ${counts.confirmed} confirmed · ${counts.unclear} unclear · ${counts.missing} missing. Every value below is cited verbatim from the client request; nothing is assumed.`,
    '',
  ]

  for (const section of analysis.sections) {
    lines.push(`## ${section.title}`, '')
    for (const item of section.items) {
      const value = item.status === 'missing' ? '_To be confirmed_' : item.value
      lines.push(`- **${item.label}:** ${value} \`[${STATUS_LABEL[item.status]}]\``)
      if (item.citation) {
        lines.push(`  - Source: "${item.citation.quote}" (chars ${item.citation.span.start}–${item.citation.span.end})`)
      }
      if (item.note && item.status === 'unclear') lines.push(`  - Note: ${item.note}`)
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
    for (const q of group) {
      body.push(`${n}. ${q.question}`)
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
