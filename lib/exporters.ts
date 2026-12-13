import { validateSpan } from './spanValidator'
import type {
  BriefItem,
  CategoryKey,
  ChangeLogEntry,
  ClientQuestion,
  ItemStatus,
  QuestionPriority,
} from '../types/brief'

const CATEGORY_ORDER: readonly CategoryKey[] = [
  'deliverables',
  'features',
  'constraints',
  'dates',
  'responsibilities',
  'vague_terms',
]

const CATEGORY_TITLES: Record<CategoryKey, string> = {
  deliverables: 'Deliverables',
  features: 'Features & Functionality',
  constraints: 'Constraints & Guardrails',
  dates: 'Timeline & Dates',
  responsibilities: 'Responsibilities',
  vague_terms: 'Vague Terms Flagged',
}

const STATUS_BADGE: Record<ItemStatus, string> = {
  confirmed: 'Confirmed',
  unclear: 'Unclear',
  conflict: 'Conflict',
  missing: 'Missing',
}

const PRIORITY_HEADINGS: Record<QuestionPriority, { title: string; subtitle: string }> = {
  1: {
    title: 'Scope Blockers',
    subtitle: 'Needed before we can lock down an accurate estimate',
  },
  2: {
    title: 'Budget & Timeline Drivers',
    subtitle: 'Directly impacts cost, effort, and delivery schedule',
  },
  3: {
    title: 'Quality & Preferences',
    subtitle: 'Helps align on expectations and what "done" looks like',
  },
}

function escapeTableCell(value: string): string {
  return value.replace(/\r?\n+/g, ' ').replace(/\|/g, '\\|').trim()
}

function formatItemLine(item: BriefItem): string[] {
  const displayValue =
    item.status === 'missing' || item.value === null ? '*To be confirmed*' : item.value.trim() || '*To be confirmed*'

  const riskSuffix = item.riskLevel ? ` · Risk: ${item.riskLevel}` : ''
  const lines: string[] = [`- **${item.label}:** ${displayValue} \`[${STATUS_BADGE[item.status]}${riskSuffix}]\``]

  if (item.status === 'conflict' && item.conflictPair) {
    const qA = item.conflictPair.quoteA.text.replace(/\r?\n+/g, ' ').trim()
    const qB = item.conflictPair.quoteB.text.replace(/\r?\n+/g, ' ').trim()
    lines.push(
      `  - Quote A: "${qA}" (chars ${item.conflictPair.quoteA.start}–${item.conflictPair.quoteA.end})`,
      `  - Quote B: "${qB}" (chars ${item.conflictPair.quoteB.start}–${item.conflictPair.quoteB.end})`,
      `  - Conflict Reason: ${item.conflictPair.reason}`,
    )
  } else if (item.citation && item.status !== 'missing') {
    const quote = item.citation.text.replace(/\r?\n+/g, ' ').trim()
    lines.push(`  - Quote: "${quote}" (chars ${item.citation.start}–${item.citation.end})`)
  }
  if (item.reasoning && item.status === 'unclear') {
    lines.push(`  - Note: ${item.reasoning}`)
  }
  if (item.needsReview && item.crossCheckNote) {
    lines.push(`  - Needs Review: ${item.crossCheckNote}`)
  }

  return lines
}

/**
 * Generates a structured Markdown project brief grouped by category,
 * marking missing values as `*To be confirmed*` and appending a
 * Sources & Quotes Verification Table for confirmed items.
 */
export function exportBriefToMarkdown(
  items: BriefItem[],
  rawText: string,
  changeLog: ChangeLogEntry[] = [],
): string {
  const safeItems = Array.isArray(items) ? items : []
  const source = typeof rawText === 'string' ? rawText : ''

  const confirmedCount = safeItems.filter((item) => item.status === 'confirmed').length
  const unclearCount = safeItems.filter((item) => item.status === 'unclear').length
  const conflictCount = safeItems.filter((item) => item.status === 'conflict').length
  const missingCount = safeItems.filter((item) => item.status === 'missing').length

  const lines: string[] = [
    '# Project Brief',
    '',
    `> ${confirmedCount} confirmed · ${unclearCount} unclear · ${conflictCount} conflict · ${missingCount} missing. Unstated fields are marked *To be confirmed*.`,
    '',
  ]

  const conflictItems = safeItems.filter((item) => item.status === 'conflict')
  if (conflictItems.length > 0) {
    lines.push('## Detected Conflicts', '')
    lines.push('> **Action Required:** The following requirements directly contradict each other and must be resolved before scoping:', '')
    for (const conflict of conflictItems) {
      lines.push(`- **${conflict.label}:** ${conflict.value ?? 'Contradictory requirements'}`)
      if (conflict.conflictPair) {
        const qA = conflict.conflictPair.quoteA.text.replace(/\r?\n+/g, ' ').trim()
        const qB = conflict.conflictPair.quoteB.text.replace(/\r?\n+/g, ' ').trim()
        lines.push(`  - Quote A: "${qA}" (chars ${conflict.conflictPair.quoteA.start}–${conflict.conflictPair.quoteA.end})`)
        lines.push(`  - Quote B: "${qB}" (chars ${conflict.conflictPair.quoteB.start}–${conflict.conflictPair.quoteB.end})`)
        lines.push(`  - Reason: ${conflict.conflictPair.reason}`)
      }
    }
    lines.push('')
  }

  for (const category of CATEGORY_ORDER) {
    const group = safeItems.filter((item) => item.category === category)
    if (group.length === 0) continue

    lines.push(`## ${CATEGORY_TITLES[category]}`, '')
    for (const item of group) {
      lines.push(...formatItemLine(item))
    }
    lines.push('')
  }

  const confirmedItems = safeItems.filter((item) => item.status === 'confirmed')
  lines.push('## Sources & Quotes Verification Table', '')

  if (confirmedItems.length === 0) {
    lines.push('_No confirmed items with source quotes yet._', '')
    return lines.join('\n').trimEnd() + '\n'
  }

  lines.push(
    '| Category | Item | Confirmed Value | Exact Source Quote | Offsets | Verification |',
    '| --- | --- | --- | --- | --- | --- |',
  )

  for (const item of confirmedItems) {
    const categoryTitle = CATEGORY_TITLES[item.category]
    const label = escapeTableCell(item.label)
    const value = escapeTableCell(item.value ?? '*To be confirmed*')

    if (item.citation && validateSpan(source, item.citation.text, item.citation.start, item.citation.end)) {
      const exactSlice = escapeTableCell(source.slice(item.citation.start, item.citation.end))
      const offsets = `${item.citation.start}–${item.citation.end}`
      lines.push(`| ${categoryTitle} | ${label} | ${value} | "${exactSlice}" | ${offsets} | Verified |`)
    } else if (item.citation) {
      const quote = escapeTableCell(item.citation.text)
      const offsets = `${item.citation.start}–${item.citation.end}`
      lines.push(`| ${categoryTitle} | ${label} | ${value} | "${quote}" | ${offsets} | Unverified offset |`)
    } else {
      lines.push(`| ${categoryTitle} | ${label} | ${value} | *Manual entry* | — | User confirmed |`)
    }
  }

  lines.push('')

  if (Array.isArray(changeLog) && changeLog.length > 0) {
    lines.push('## Change Log (Client Replies)', '')
    lines.push(
      '| Field | Status Change | New Value | Supporting Reply Quote |',
      '| --- | --- | --- | --- |',
    )
    for (const entry of changeLog) {
      const label = escapeTableCell(entry.itemLabel)
      const transition = `${STATUS_BADGE[entry.previousStatus]} → ${STATUS_BADGE[entry.newStatus]}`
      const newValue = escapeTableCell(entry.newValue ?? '*To be confirmed*')
      const quote = escapeTableCell(entry.replyQuote.text)
      lines.push(`| ${label} | ${transition} | ${newValue} | "${quote}" |`)
    }
    lines.push('')
  }

  return lines.join('\n').trimEnd() + '\n'
}

/**
 * Generates a polite, ready-to-send client clarification email from all
 * included questions, ordered by priority (1 -> 2 -> 3).
 */
export function exportClientEmail(questions: ClientQuestion[], projectName?: string): string {
  const safeQuestions = Array.isArray(questions) ? questions : []
  const trimmedName = typeof projectName === 'string' ? projectName.trim() : ''
  const subjectTarget = trimmedName.length > 0 ? trimmedName : 'Your Project'

  const included = safeQuestions
    .filter((question) => question.includedInEmail)
    .slice()
    .sort((a, b) => a.priority - b.priority || Number(Boolean(b.isConflict)) - Number(Boolean(a.isConflict)))

  if (included.length === 0) {
    return [
      `Subject: ${subjectTarget} — Ready to Prepare Your Proposal`,
      '',
      'Hi there,',
      '',
      `Thanks for sharing the details for ${trimmedName.length > 0 ? trimmedName : 'your project'}. Everything we need to scope this accurately is clear, so we have no open questions at the moment.`,
      '',
      "We'll put together a structured brief and timeline for your review shortly.",
      '',
      'Best regards,',
    ].join('\n')
  }

  const lines: string[] = [
    `Subject: Quick questions before we scope ${subjectTarget}`,
    '',
    'Hi there,',
    '',
    `Thanks for sending over the details for ${trimmedName.length > 0 ? trimmedName : 'your project'}. To make sure our estimate and timeline match what you have in mind—without guessing on any open details—could you clarify a few quick points?`,
    '',
  ]

  let index = 1
  for (const priority of [1, 2, 3] as const) {
    const group = included.filter((question) => question.priority === priority)
    if (group.length === 0) continue

    const meta = PRIORITY_HEADINGS[priority]
    lines.push(`${meta.title} (${meta.subtitle}):`)
    for (const question of group) {
      const prefix = question.isConflict ? '[Conflict] ' : ''
      lines.push(`${index}. ${prefix}${question.questionText.trim()}`)
      index += 1
    }
    lines.push('')
  }

  lines.push(
    'Brief bullet points or quick estimates are completely fine—even "not sure yet" helps us plan the right options. Once you reply, we will send back a confirmed project brief and next steps.',
    '',
    'Best regards,',
  )

  return lines.join('\n')
}
