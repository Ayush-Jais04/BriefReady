import { sanitizeParsingResult } from './spanValidator'
import type {
  BriefItem,
  CategoryKey,
  ClientQuestion,
  ItemStatus,
  ParsingResult,
  QuestionPriority,
  RiskLevel,
  SpanOffset,
  VagueTerm,
} from '../types/brief'

export const MAX_RAW_TEXT_LENGTH = 100_000

export class BriefParseError extends Error {
  readonly code: 'invalid_input' | 'too_large'

  constructor(message: string, code: 'invalid_input' | 'too_large') {
    super(message)
    this.name = 'BriefParseError'
    this.code = code
  }
}

type VagueKind =
  | 'aesthetic'
  | 'scope'
  | 'usability'
  | 'time'
  | 'cost'
  | 'hedge'
  | 'seo'
  | 'performance'

interface Hit {
  start: number
  end: number
  text: string
}

interface Detection {
  value: string
  span: SpanOffset
  status: 'confirmed' | 'unclear'
  reasoning?: string
  riskLevel?: RiskLevel | null
  question?: string
  priority?: QuestionPriority
  /** Quantitative fact. Time/cost hedges in the same sentence do not overturn it. */
  concrete?: boolean
}

interface InternalVague extends VagueTerm {
  kind: VagueKind
  priority: QuestionPriority
}

interface Slot {
  id: string
  category: CategoryKey
  label: string
  priority: QuestionPriority
  missingQuestion: string
  unclearQuestion: string
  impact: string
}

const MAX_QUOTE = 160

const IMPACT: Record<QuestionPriority, string> = {
  1: 'Scope blocker: the estimate is not reliable until this is settled.',
  2: 'Cost driver: the answer changes price, effort, or the schedule.',
  3: 'Quality definition: the answer defines what good and done look like.',
}

const VAGUE_PRIORITY: Record<VagueKind, QuestionPriority> = {
  scope: 1,
  hedge: 1,
  time: 2,
  cost: 2,
  seo: 2,
  aesthetic: 3,
  usability: 3,
  performance: 3,
}

const VAGUE_REASON: Record<VagueKind, string> = {
  scope: 'Open-ended scope',
  hedge: 'Not a firm commitment',
  time: 'No concrete date',
  cost: 'No budget figure',
  seo: 'No measurable SEO goal',
  aesthetic: 'Subjective style',
  usability: 'No usability criteria',
  performance: 'No performance target',
}

const VAGUE_RULES: { kind: VagueKind; risk: RiskLevel; patterns: string[] }[] = [
  {
    kind: 'scope',
    risk: 'high',
    patterns: ['etc', 'and so on', 'everything', 'all the usual', 'standard features', 'the usual stuff', 'stuff like that', 'things like that'],
  },
  {
    kind: 'scope',
    risk: 'medium',
    patterns: ['simple', 'basic', 'lightweight', 'straightforward'],
  },
  {
    kind: 'time',
    risk: 'high',
    patterns: ['asap', 'as soon as possible', 'right away', 'urgent(?:ly)?', 'rush', 'quickly'],
  },
  {
    kind: 'cost',
    risk: 'high',
    patterns: ['cheap', 'affordable', 'budget[- ]friendly', 'inexpensive', 'not too expensive', 'reasonabl(?:e|y priced)'],
  },
  {
    kind: 'performance',
    risk: 'medium',
    patterns: ['fast[- ]loading', 'lightning fast', 'snappy'],
  },
  {
    kind: 'aesthetic',
    risk: 'medium',
    patterns: ['modern', 'sleek', 'minimal(?:ist)?', 'elegant', 'premium', 'professional', 'beautiful', 'eye[- ]catching', 'stylish', 'high[- ]end', 'polished'],
  },
  {
    kind: 'usability',
    risk: 'medium',
    patterns: ['user[- ]friendly', 'easy to use', 'easy to navigate', 'intuitive', 'seamless', 'mobile[- ]friendly'],
  },
  {
    kind: 'seo',
    risk: 'medium',
    patterns: ['seo[- ]friendly', 'seo[- ]optimi[sz]ed', 'good seo', 'rank (?:well|high)'],
  },
  {
    kind: 'hedge',
    risk: 'medium',
    patterns: ['maybe', 'probably', 'perhaps', 'kind of', 'sort of', 'something like', 'not sure', 'ideally', 'if possible'],
  },
]

const DELIVERABLE_RULES: { label: string; pattern: RegExp; skipIfOwned?: boolean }[] = [
  { label: 'E-commerce storefront', pattern: /\b(?:online (?:store|shop)|e-?commerce(?: (?:site|store))?|web ?shop|shopify store)\b/i },
  { label: 'Website', pattern: /\b(?:web ?site|landing page|[a-z]+ site)\b/i },
  { label: 'Mobile app', pattern: /\b(?:mobile app|ios app|android app)\b/i },
  { label: 'Web app / portal', pattern: /\b(?:web app|customer portal|client portal|dashboard)\b/i },
  { label: 'Logo / brand identity', pattern: /\b(?:logo|branding|brand identity|style guide)\b/i, skipIfOwned: true },
]

const FEATURE_RULES: { label: string; pattern: RegExp }[] = [
  { label: 'Online ordering', pattern: /\b(?:online ordering|order online|place (?:pre-?)?orders?|pre-?orders?)\b/i },
  { label: 'Cart & checkout', pattern: /\b(?:shopping cart|checkout|check out)\b/i },
  { label: 'Payments', pattern: /\b(?:payments?|pay online|stripe|paypal|apple pay|credit cards?)\b/i },
  { label: 'Booking / reservations', pattern: /\b(?:booking|reservations?|appointments?)\b/i },
  { label: 'Menu display', pattern: /\bmenu\b/i },
  { label: 'Contact form', pattern: /\b(?:contact form|inquiry form|enquiry form|quote form)\b/i },
  { label: 'Product catalog', pattern: /\b(?:product (?:catalog|catalogue|pages?|listings?)|catalog)\b/i },
  { label: 'Inventory management', pattern: /\b(?:inventory|stock levels)\b/i },
  { label: 'Gallery', pattern: /\bgallery\b/i },
  { label: 'Blog', pattern: /\bblog\b/i },
  { label: 'Newsletter signup', pattern: /\b(?:newsletter|email (?:list|signup|sign-up)|mailing list)\b/i },
  { label: 'Customer accounts', pattern: /\b(?:log ?in|user accounts?|customer accounts?|sign[- ]?in|membership)\b/i },
  { label: 'Search & filters', pattern: /\b(?:search|filters?|filtering)\b/i },
  { label: 'Reviews', pattern: /\b(?:reviews?|testimonials?|ratings?)\b/i },
  { label: 'Delivery / pickup', pattern: /\b(?:shipping|local pickup|pick-?up|home delivery)\b/i },
  { label: 'Discount codes', pattern: /\b(?:discount(?: codes?)?|coupons?|promo codes?)\b/i },
  { label: 'Subscriptions', pattern: /\bsubscriptions?\b/i },
  { label: 'Map & opening hours', pattern: /\b(?:opening hours|store hours)\b/i },
  { label: 'Social integration', pattern: /\b(?:instagram|facebook|tiktok|social media) (?:feed|integration|links?|icons?)\b/i },
  { label: 'Multilingual', pattern: /\b(?:multilingual|multiple languages|translations?)\b/i },
  { label: 'Analytics', pattern: /\b(?:analytics|tracking)\b/i },
  { label: 'Self-editing (CMS)', pattern: /\b(?:cms|admin panel)\b/i },
  { label: 'SEO', pattern: /\bseo\b/i },
]

const NUMBER_WORDS = '\\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty'

const CALENDAR_DATE =
  /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:january|february|march|april|may|june|july|august|september|october|november|december)\b|\b(?:in|within)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(?:days?|weeks?|months?)\b|\bq[1-4]\b|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/i

const HOLIDAY =
  /\b(?:christmas|black friday|thanksgiving|valentine'?s(?: day)?|easter|holiday season|the holidays|holidays)\b/i

const ASAP = /\b(?:asap|as soon as possible|right away|urgent(?:ly)?|rush|quickly)\b/i

const MONEY = /(?:\$|€|£)\s?\d[\d,.]*\s?k?|\b\d+(?:\.\d+)?\s?k\b|\b\d[\d,]*\s?(?:dollars|usd|eur|gbp)\b/i

const PLATFORM = /\b(?:shopify|wordpress|woocommerce|wix|squarespace|webflow|next\.?js|react|framer)\b/i

const REGION = /\b(?:US|U\.S\.A?\.?)(?:\s+and\s+Canada)?|\bUnited States\b|\bCanada\b|\bUnited Kingdom\b|\bEuropean Union\b|\bworldwide\b/g

const CLIENT_OWNER =
  /\b(?:we|i|our (?:team|photographer|designer|staff|copywriter)|my (?:team|partner|photographer|wife|husband|daughter|son|staff))\b[^.!?;\n]{0,48}?\b(?:provide|send|supply|write|take|shoot|have|has|own|handle|create|design|cover|manage|deliver|will)\b|\b(?:already have|ourselves|myself)\b/i

const AGENCY_OWNER =
  /\b(?:you|your team|agency)\b[^.!?;\n]{0,48}?\b(?:provide|write|take|shoot|handle|create|design|set ?up|manage|source|cover|will|need|do)\b/i

const LAUNCH_CONTEXT = /\b(?:launch|live|deadline|due|ready|go[- ]live|done|finished|complete|open)\b/i

const TRIM = /[\s"'“”‘’\-—–,:()]/

const PAGE_NAMES = ['home', 'about', 'contact', 'services', 'faq', 'shop', 'gallery', 'blog', 'pricing', 'team', 'menu']

const SLOTS: Record<string, Slot> = {
  pages: {
    id: 'deliverable-pages',
    category: 'deliverables',
    label: 'Page / screen count',
    priority: 1,
    missingQuestion: 'How many pages or screens do you need, and what are they called?',
    unclearQuestion: 'How many pages or screens, exactly, and what is each one called?',
    impact: IMPACT[1],
  },
  platform: {
    id: 'constraint-platform',
    category: 'constraints',
    label: 'Platform / CMS',
    priority: 2,
    missingQuestion: 'Do you have a required platform (Shopify, WordPress, Webflow, custom), or should we recommend one?',
    unclearQuestion: 'Which platform should this be built on, and is that fixed?',
    impact: IMPACT[2],
  },
  budget: {
    id: 'constraint-budget',
    category: 'constraints',
    label: 'Budget',
    priority: 2,
    missingQuestion: 'What budget range is set aside for this project?',
    unclearQuestion: 'What budget range have you set aside (for example under $3k, $3–8k, or $8k+)?',
    impact: IMPACT[2],
  },
  revisions: {
    id: 'constraint-revisions',
    category: 'constraints',
    label: 'Review rounds',
    priority: 2,
    missingQuestion: 'How many rounds of revisions are included before sign-off?',
    unclearQuestion: 'How many revision rounds are included before extra changes are out of scope?',
    impact: IMPACT[2],
  },
  region: {
    id: 'constraint-region',
    category: 'constraints',
    label: 'Service region',
    priority: 2,
    missingQuestion: 'Which countries or regions must the project support?',
    unclearQuestion: 'Which countries or regions are in scope for launch?',
    impact: IMPACT[2],
  },
  devices: {
    id: 'constraint-devices',
    category: 'constraints',
    label: 'Device support',
    priority: 3,
    missingQuestion: 'Which devices and browsers must be supported at launch?',
    unclearQuestion: 'Which devices and browsers are required, and which are explicitly out of scope?',
    impact: IMPACT[3],
  },
  deadline: {
    id: 'date-deadline',
    category: 'dates',
    label: 'Launch deadline',
    priority: 2,
    missingQuestion: 'What is the target launch date, and is it fixed or flexible?',
    unclearQuestion: 'What is the latest launch date that still works, and is a specific event driving it?',
    impact: IMPACT[2],
  },
  copy: {
    id: 'resp-copy',
    category: 'responsibilities',
    label: 'Website copy',
    priority: 2,
    missingQuestion: 'Who writes the copy — your team, or is copywriting in our scope?',
    unclearQuestion: 'Who writes the copy, and is copywriting included in this scope?',
    impact: IMPACT[2],
  },
  imagery: {
    id: 'resp-imagery',
    category: 'responsibilities',
    label: 'Photography & images',
    priority: 2,
    missingQuestion: 'Who supplies photography and images?',
    unclearQuestion: 'Who supplies the final images, and how many are needed?',
    impact: IMPACT[2],
  },
  brand: {
    id: 'resp-brand',
    category: 'responsibilities',
    label: 'Brand assets',
    priority: 2,
    missingQuestion: 'Do you have a logo, colors, and fonts, or is branding part of this project?',
    unclearQuestion: 'Which brand assets will you supply, and is creating a logo in scope?',
    impact: IMPACT[2],
  },
  hosting: {
    id: 'resp-hosting',
    category: 'responsibilities',
    label: 'Hosting & domain',
    priority: 2,
    missingQuestion: 'Who purchases and manages the domain and hosting?',
    unclearQuestion: 'Who owns the domain and hosting accounts after launch?',
    impact: IMPACT[2],
  },
  maintenance: {
    id: 'resp-maintenance',
    category: 'responsibilities',
    label: 'Post-launch maintenance',
    priority: 2,
    missingQuestion: 'Who maintains the project after launch? Do you need a support plan?',
    unclearQuestion: 'What does post-launch support include, and for how long?',
    impact: IMPACT[2],
  },
  signoff: {
    id: 'resp-signoff',
    category: 'responsibilities',
    label: 'Approval & sign-off',
    priority: 3,
    missingQuestion: 'Who has final approval, and how quickly can they turn feedback around?',
    unclearQuestion: 'Who signs off, and what is their feedback turnaround?',
    impact: IMPACT[3],
  },
  acceptance: {
    id: 'constraint-acceptance',
    category: 'constraints',
    label: 'Acceptance criteria',
    priority: 3,
    missingQuestion: 'What has to be true for you to call the project finished?',
    unclearQuestion: 'Which checks have to pass before you accept the work as done?',
    impact: IMPACT[3],
  },
  success: {
    id: 'constraint-success',
    category: 'constraints',
    label: 'Success metric',
    priority: 3,
    missingQuestion: 'How will you measure success after launch?',
    unclearQuestion: 'What number would count as success, and by when?',
    impact: IMPACT[3],
  },
}

function findAll(text: string, pattern: RegExp): Hit[] {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`
  const re = new RegExp(pattern.source, flags)
  const hits: Hit[] = []
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    if (match[0].length === 0) {
      re.lastIndex += 1
      continue
    }
    const start = match.index
    const end = start + match[0].length
    hits.push({ start, end, text: text.slice(start, end) })
    if (hits.length >= 100) break
  }
  return hits
}

const findFirst = (text: string, pattern: RegExp): Hit | null => findAll(text, pattern)[0] ?? null

function isBoundary(text: string, index: number): boolean {
  const ch = text[index]
  if (ch === '\n' || ch === ';' || ch === '!' || ch === '?') return true
  if (ch === '.') {
    const next = text[index + 1]
    return next === undefined || /\s/.test(next)
  }
  return false
}

function spanOf(text: string, start: number, end: number): SpanOffset {
  const safeStart = Math.max(0, Math.min(start, text.length))
  const safeEnd = Math.max(safeStart, Math.min(end, text.length))
  return { start: safeStart, end: safeEnd, text: text.slice(safeStart, safeEnd) }
}

function trimSpan(text: string, start: number, end: number): SpanOffset {
  let s = start
  let e = end
  while (s < e && TRIM.test(text[s] ?? '')) s += 1
  while (e > s && TRIM.test(text[e - 1] ?? '')) e -= 1
  if (e <= s) return spanOf(text, start, end)
  return spanOf(text, s, e)
}

function containsHit(span: SpanOffset, hitStart: number, hitEnd: number): boolean {
  return span.start <= hitStart && span.end >= hitEnd
}

function clauseAround(text: string, hitStart: number, hitEnd: number): SpanOffset {
  let s = hitStart
  while (s > 0 && !isBoundary(text, s - 1)) s -= 1
  let e = hitEnd
  while (e < text.length && !isBoundary(text, e)) e += 1
  let span = trimSpan(text, s, e)

  const soft = /,\s+(?:and|but|so)\s+(?:i|we|you|they|it|our|my|maybe|also)\b/gi
  const clause = text.slice(span.start, span.end)
  let left = span.start
  let right = span.end
  let match: RegExpExecArray | null
  while ((match = soft.exec(clause)) !== null) {
    const commaAt = span.start + match.index
    if (commaAt + 1 <= hitStart) left = commaAt + 1
    else if (commaAt >= hitEnd && commaAt < right) right = commaAt
  }
  span = trimSpan(text, left, right)

  if (span.end - span.start > MAX_QUOTE) {
    let cs = hitStart
    while (cs > span.start && text[cs - 1] !== ',') cs -= 1
    let ce = hitEnd
    while (ce < span.end && text[ce] !== ',') ce += 1
    span = trimSpan(text, cs, ce)
  }

  if (span.end - span.start > MAX_QUOTE) {
    let ws = Math.max(span.start, hitStart - 45)
    let we = Math.min(span.end, hitEnd + 45)
    while (ws > span.start && !/\s/.test(text[ws - 1] ?? '')) ws -= 1
    while (we < span.end && !/\s/.test(text[we] ?? '')) we += 1
    span = trimSpan(text, ws, we)
  }

  if (!containsHit(span, hitStart, hitEnd) || span.text.length === 0) {
    return spanOf(text, hitStart, hitEnd)
  }
  return span
}

function capitalize(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return trimmed
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
}

function inline(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function ownerOf(quote: string): 'client' | 'agency' | null {
  if (AGENCY_OWNER.test(quote)) return 'agency'
  if (CLIENT_OWNER.test(quote)) return 'client'
  return null
}

const OWNER_LABEL = { client: 'Client to provide', agency: 'Agency to provide' } as const

function overlaps(a: { start: number; end: number }, b: { start: number; end: number }): boolean {
  return a.start < b.end && b.start < a.end
}

function higherRisk(current: RiskLevel | null | undefined, next: RiskLevel): RiskLevel {
  const rank: Record<RiskLevel, number> = { low: 1, medium: 2, high: 3 }
  if (!current) return next
  return rank[current] >= rank[next] ? current : next
}

function vagueQuestion(kind: VagueKind, phrase: string, quote: string): string {
  const term = inline(phrase)
  const context = inline(quote)
  switch (kind) {
    case 'aesthetic':
      return `When you say "${term}", which 2–3 existing sites capture the look you want, and what should we copy from each?`
    case 'scope':
      return `Could you list every item you meant by "${term}"? Anything not listed will be treated as out of scope.`
    case 'usability':
      return `"${term}" needs a concrete bar. Which tasks must a first-time visitor finish without help?`
    case 'time':
      return `You mentioned "${term}". What is the latest launch date that still works, and is an event driving it?`
    case 'cost':
      return `You described the budget as "${term}". What range is actually set aside?`
    case 'hedge':
      return `Is this a firm requirement or optional? Please confirm "${context}" as in or out of scope.`
    case 'seo':
      return `Which search terms should the project rank for, and is ongoing SEO in scope or only launch setup?`
    case 'performance':
      return `What load time is acceptable on a mobile connection (for example under 2 seconds)?`
  }
}

function detectVagueTerms(text: string): InternalVague[] {
  const candidates: InternalVague[] = []
  for (const rule of VAGUE_RULES) {
    for (const pattern of rule.patterns) {
      let re: RegExp
      try {
        re = new RegExp(`\\b(?:${pattern})(?![\\w'-])`, 'gi')
      } catch {
        continue
      }
      for (const hit of findAll(text, re)) {
        const span = spanOf(text, hit.start, hit.end)
        const clause = clauseAround(text, hit.start, hit.end)
        candidates.push({
          id: `vague-${span.start}-${span.end}`,
          phrase: span.text,
          span,
          riskLevel: rule.risk,
          explanation: VAGUE_REASON[rule.kind],
          suggestedQuestion: vagueQuestion(rule.kind, span.text, clause.text),
          kind: rule.kind,
          priority: VAGUE_PRIORITY[rule.kind],
        })
      }
    }
  }

  candidates.sort(
    (a, b) => b.span.end - b.span.start - (a.span.end - a.span.start) || a.span.start - b.span.start,
  )
  const accepted: InternalVague[] = []
  for (const candidate of candidates) {
    const clash = accepted.some((kept) => overlaps(kept.span, candidate.span))
    if (!clash) accepted.push(candidate)
  }
  accepted.sort((a, b) => a.span.start - b.span.start)
  return accepted.map((term) => ({ ...term, id: `vague-${term.span.start}-${term.span.end}` }))
}

function shouldFlip(kind: VagueKind, concrete: boolean | undefined): boolean {
  if (concrete && (kind === 'time' || kind === 'cost')) return false
  return true
}

function ownershipSlot(text: string, pattern: RegExp, unclearLead: string): Detection | null {
  const hit = findFirst(text, pattern)
  if (!hit) return null
  const span = clauseAround(text, hit.start, hit.end)
  const owner = ownerOf(span.text)
  if (!owner) {
    return {
      value: 'Mentioned — owner not stated',
      span,
      status: 'unclear',
      reasoning: 'Ownership not stated',
      riskLevel: 'high',
      question: `${unclearLead} You wrote "${inline(span.text)}".`,
      priority: 2,
    }
  }
  return { value: OWNER_LABEL[owner], span, status: 'confirmed', concrete: true }
}

function presence(text: string, pattern: RegExp, value: (hit: Hit) => string): Detection | null {
  const hit = findFirst(text, pattern)
  if (!hit) return null
  return { value: value(hit), span: clauseAround(text, hit.start, hit.end), status: 'confirmed', concrete: true }
}

function detectPages(text: string): Detection | null {
  const count = findFirst(text, new RegExp(`\\b(?:${NUMBER_WORDS})\\s+(?:[a-z]+\\s+)?(?:pages?|screens?)\\b`, 'i'))
  if (count) {
    return {
      value: capitalize(count.text),
      span: clauseAround(text, count.start, count.end),
      status: 'confirmed',
      concrete: true,
    }
  }

  const named = PAGE_NAMES.map((name) => ({
    name,
    hit: findFirst(text, new RegExp(`\\b${name}(?: page)?\\b(?=[^.!?;\\n]*\\bpages?\\b)|\\b${name} page\\b`, 'i')),
  }))
    .filter((entry): entry is { name: string; hit: Hit } => entry.hit !== null)
    .sort((a, b) => a.hit.start - b.hit.start)

  if (named.length >= 2) {
    const first = named[0]?.hit
    const last = named[named.length - 1]?.hit
    if (first && last) {
      return {
        value: named.map((entry) => capitalize(entry.name)).join(', '),
        span: clauseAround(text, first.start, last.end),
        status: 'confirmed',
        concrete: true,
      }
    }
  }

  const loose = findFirst(text, /\b(?:pages?|screens?)\b/i)
  if (!loose) return null
  return {
    value: 'Pages mentioned — count not stated',
    span: clauseAround(text, loose.start, loose.end),
    status: 'unclear',
    reasoning: 'No page count',
    riskLevel: 'medium',
    question: 'How many pages or screens, exactly?',
    priority: 1,
  }
}

function detectDeadline(text: string): Detection | null {
  const dates = findAll(text, CALENDAR_DATE)
  if (dates.length > 0) {
    const preferred =
      dates.find((hit) => LAUNCH_CONTEXT.test(clauseAround(text, hit.start, hit.end).text)) ?? dates[0]
    if (preferred) {
      return {
        value: capitalize(preferred.text),
        span: clauseAround(text, preferred.start, preferred.end),
        status: 'confirmed',
        concrete: true,
      }
    }
  }

  const holiday = findFirst(text, HOLIDAY)
  if (holiday) {
    const span = clauseAround(text, holiday.start, holiday.end)
    return {
      value: capitalize(holiday.text),
      span,
      status: 'unclear',
      reasoning: 'No concrete date',
      riskLevel: 'high',
      question: `You mentioned "${inline(holiday.text)}". What calendar date should we plan to?`,
      priority: 2,
    }
  }

  const asap = findFirst(text, ASAP)
  if (!asap) return null
  const span = clauseAround(text, asap.start, asap.end)
  return {
    value: 'No date given',
    span,
    status: 'unclear',
    reasoning: 'No concrete date',
    riskLevel: 'high',
    question: `You mentioned "${inline(asap.text)}". What is the latest launch date that still works?`,
    priority: 2,
  }
}

function detectBudget(text: string): Detection | null {
  const money = findFirst(text, MONEY)
  if (money) {
    return {
      value: money.text.trim(),
      span: clauseAround(text, money.start, money.end),
      status: 'confirmed',
      concrete: true,
    }
  }
  const vague = findFirst(text, /\b(?:budget|cheap|affordable|inexpensive|low[- ]cost|not too expensive)\b/i)
  if (!vague) return null
  const span = clauseAround(text, vague.start, vague.end)
  return {
    value: 'No figure given',
    span,
    status: 'unclear',
    reasoning: 'No budget figure',
    riskLevel: 'high',
    question: 'What budget range have you set aside?',
    priority: 2,
  }
}

function detectRevisions(text: string): Detection | null {
  const count = findFirst(text, new RegExp(`\\b(?:${NUMBER_WORDS})\\s+(?:rounds?|revisions?)\\b`, 'i'))
  if (count) {
    return {
      value: capitalize(count.text),
      span: clauseAround(text, count.start, count.end),
      status: 'confirmed',
      concrete: true,
    }
  }
  const loose = findFirst(text, /\b(?:revisions?|feedback rounds?)\b/i)
  if (!loose) return null
  return {
    value: 'Mentioned — count not stated',
    span: clauseAround(text, loose.start, loose.end),
    status: 'unclear',
    reasoning: 'No revision limit',
    riskLevel: 'medium',
    question: 'How many revision rounds are included?',
    priority: 2,
  }
}

function detectSignoff(text: string): Detection | null {
  const hit = findFirst(text, /\b(?:approve|approval|sign[- ]?off|signs off|final say|decision[- ]maker)\b/i)
  if (!hit) return null
  const span = clauseAround(text, hit.start, hit.end)
  const who = /\b(?:[Mm]y|[Oo]ur) [a-z]+(?: [a-z]+)?(?: [A-Z][a-z]+)?/.exec(span.text)
  return {
    value: who ? `Approver: ${who[0]}` : 'Approval step mentioned',
    span,
    status: 'confirmed',
    concrete: true,
  }
}

function detectSuccess(text: string): Detection | null {
  const hit = findFirst(
    text,
    /\b(?:success|increase|grow|boost|more (?:orders|sales|customers|leads|bookings)|conversion(?: rate)?)\b/i,
  )
  if (!hit) return null
  const span = clauseAround(text, hit.start, hit.end)
  const metric = /\d+(?:\.\d+)?\s?%|\b\d+\s?(?:orders|sales|leads|bookings|visitors|customers)\b/i.exec(span.text)
  if (metric) {
    return { value: metric[0], span, status: 'confirmed', concrete: true }
  }
  return {
    value: 'Goal stated — no target number',
    span,
    status: 'unclear',
    reasoning: 'No measurable target',
    riskLevel: 'medium',
    question: `You mentioned "${inline(span.text)}". What specific number would count as success, and by when?`,
    priority: 3,
  }
}

function detectAcceptance(text: string): Detection | null {
  return presence(
    text,
    /\b(?:done when|complete when|finished when|ready when|acceptance criteria|must (?:work|load|be able)|should be able to)\b/i,
    () => 'Criteria stated',
  )
}

function detectDevices(text: string): Detection | null {
  return presence(text, /\b(?:mobile[- ]friendly|responsive|works? on (?:phones|mobile)|mobile[- ]first)\b/i, () => 'Mobile-responsive')
}

function detectMaintenance(text: string): Detection | null {
  return presence(text, /\b(?:maintenance|maintain|retainer|support plan|ongoing support)\b/i, (hit) =>
    /retainer/i.test(hit.text) ? 'Ongoing retainer' : 'Ongoing maintenance requested',
  )
}

function detectRegion(text: string): Detection | null {
  const hit = findFirst(text, REGION)
  if (!hit) return null
  return {
    value: hit.text.trim(),
    span: clauseAround(text, hit.start, hit.end),
    status: 'confirmed',
    concrete: true,
  }
}

const DETECTORS: Record<string, (text: string) => Detection | null> = {
  pages: detectPages,
  platform: (text) => presence(text, PLATFORM, (hit) => capitalize(hit.text)),
  budget: detectBudget,
  revisions: detectRevisions,
  region: detectRegion,
  devices: detectDevices,
  deadline: detectDeadline,
  copy: (text) =>
    ownershipSlot(
      text,
      /\b(?:copy|copywriting|text|wording|descriptions?|written content|write-?ups?)\b/i,
      'Who provides the copy?',
    ),
  imagery: (text) =>
    ownershipSlot(
      text,
      /\b(?:photos?|photography|photographer|images?|pictures?|product shots?)\b/i,
      'Who provides the images?',
    ),
  brand: (text) =>
    ownershipSlot(
      text,
      /\b(?:logo|brand colou?rs?|brand fonts?|brand guidelines?|style guide|branding)\b/i,
      'Who provides brand assets?',
    ),
  hosting: (text) => ownershipSlot(text, /\b(?:hosting|hosted|domain|dns)\b/i, 'Who manages hosting and the domain?'),
  maintenance: detectMaintenance,
  signoff: detectSignoff,
  acceptance: detectAcceptance,
  success: detectSuccess,
}

function publicVague(term: InternalVague): VagueTerm {
  return {
    id: term.id,
    phrase: term.phrase,
    span: term.span,
    riskLevel: term.riskLevel,
    explanation: term.explanation,
    suggestedQuestion: term.suggestedQuestion,
  }
}

function triggerIndex(raw: string, phrase: string): number {
  if (!phrase) return Number.MAX_SAFE_INTEGER
  const index = raw.indexOf(phrase)
  return index === -1 ? Number.MAX_SAFE_INTEGER : index
}

/**
 * Deterministic brief extraction. Every citation is sliced from `rawText` and then
 * passed through the span sanitizer, so a quote cannot be invented by this path.
 */
export function parseClientRequest(rawText: string): ParsingResult {
  if (typeof rawText !== 'string') {
    throw new BriefParseError('Request text must be a string.', 'invalid_input')
  }
  if (rawText.length > MAX_RAW_TEXT_LENGTH) {
    throw new BriefParseError(
      `Request text is too long to parse (limit ${MAX_RAW_TEXT_LENGTH} characters).`,
      'too_large',
    )
  }
  if (rawText.trim().length === 0) {
    return sanitizeParsingResult({ rawText, items: [], vagueTerms: [], questions: [] })
  }

  const vagueInternal = detectVagueTerms(rawText)
  const items: BriefItem[] = []
  const questions: ClientQuestion[] = []
  const coveredVague = new Set<string>()
  const usedIds = new Set<string>()

  const takeId = (seed: string): string => {
    let next = seed
    let n = 2
    while (usedIds.has(next)) {
      next = `${seed}-${n}`
      n += 1
    }
    usedIds.add(next)
    return next
  }

  const pushQuestion = (
    id: string,
    priority: QuestionPriority,
    category: CategoryKey,
    triggerPhrase: string,
    questionText: string,
    impact: string,
  ) => {
    questions.push({
      id,
      priority,
      category,
      triggerPhrase,
      questionText,
      impactExplanation: impact,
      includedInEmail: true,
    })
  }

  const attachVague = (detection: Detection): { status: ItemStatus; reasoning?: string; riskLevel: RiskLevel | null; vague?: InternalVague } => {
    const inside = vagueInternal.filter(
      (term) => overlaps(term.span, detection.span) && shouldFlip(term.kind, detection.concrete),
    )
    if (detection.status === 'unclear' || inside.length === 0) {
      return {
        status: detection.status,
        reasoning: detection.reasoning,
        riskLevel: detection.riskLevel ?? null,
        vague: inside[0],
      }
    }
    const ranked = [...inside].sort((a, b) => a.priority - b.priority || a.span.start - b.span.start)
    const top = ranked[0]
    const phrases = inside.map((term) => `"${term.phrase}"`).join(', ')
    return {
      status: 'unclear',
      reasoning: top ? `${top.explanation}: ${phrases}` : detection.reasoning,
      riskLevel: inside.reduce<RiskLevel | null>((risk, term) => higherRisk(risk, term.riskLevel), null),
      vague: top,
    }
  }

  const pushDetected = (slot: Slot, detection: Detection | null) => {
    if (!detection) {
      const id = takeId(slot.id)
      items.push({
        id,
        category: slot.category,
        label: slot.label,
        value: null,
        status: 'missing',
        citation: null,
        riskLevel: null,
      })
      pushQuestion(takeId(`q-${slot.id}`), slot.priority, slot.category, '', slot.missingQuestion, slot.impact)
      return
    }

    const attached = attachVague(detection)
    const id = takeId(slot.id)
    items.push({
      id,
      category: slot.category,
      label: slot.label,
      value: detection.value,
      status: attached.status,
      citation: detection.span,
      riskLevel: attached.riskLevel,
      ...(attached.reasoning ? { reasoning: attached.reasoning } : {}),
    })

    if (attached.status !== 'unclear') return

    const vague = attached.vague
    const questionText = detection.question ?? vague?.suggestedQuestion ?? slot.unclearQuestion
    const priority = detection.priority ?? vague?.priority ?? slot.priority
    if (vague && !detection.question) coveredVague.add(vague.id)
    vagueInternal.forEach((term) => {
      if (overlaps(term.span, detection.span)) coveredVague.add(term.id)
    })
    pushQuestion(
      takeId(`q-${slot.id}`),
      priority,
      vague && !detection.question ? 'vague_terms' : slot.category,
      detection.span.text,
      questionText,
      slot.impact,
    )
  }

  const deliverableHits: { label: string; hit: Hit }[] = []
  for (const rule of DELIVERABLE_RULES) {
    const hit = findFirst(rawText, rule.pattern)
    if (!hit) continue
    if (rule.skipIfOwned && ownerOf(clauseAround(rawText, hit.start, hit.end).text) === 'client') continue
    deliverableHits.push({ label: rule.label, hit })
  }
  deliverableHits.sort((a, b) => a.hit.start - b.hit.start)

  if (deliverableHits.length === 0) {
    pushDetected(
      {
        id: 'deliverable-primary',
        category: 'deliverables',
        label: 'Primary deliverable',
        priority: 1,
        missingQuestion: 'What exactly are we delivering — a website, an online store, an app, or something else?',
        unclearQuestion: 'What is the primary thing we are shipping in the first version?',
        impact: IMPACT[1],
      },
      null,
    )
  } else {
    deliverableHits.forEach((entry, index) => {
      pushDetected(
        {
          id: `deliverable-${index}`,
          category: 'deliverables',
          label: index === 0 ? 'Primary deliverable' : 'Additional deliverable',
          priority: 1,
          missingQuestion: 'What exactly are we delivering?',
          unclearQuestion: 'What is included in this deliverable for the first version?',
          impact: IMPACT[1],
        },
        {
          value: entry.label,
          span: clauseAround(rawText, entry.hit.start, entry.hit.end),
          status: 'confirmed',
        },
      )
    })
  }

  pushDetected(SLOTS.pages, DETECTORS.pages(rawText))

  const featureHits = FEATURE_RULES.map((rule) => ({ rule, hit: findFirst(rawText, rule.pattern) }))
    .filter((entry): entry is { rule: (typeof FEATURE_RULES)[number]; hit: Hit } => entry.hit !== null)
    .sort((a, b) => a.hit.start - b.hit.start)

  if (featureHits.length === 0) {
    pushDetected(
      {
        id: 'features-core',
        category: 'features',
        label: 'Launch features',
        priority: 1,
        missingQuestion: 'Which features must work at launch?',
        unclearQuestion: 'Which features are required in the first version, and which can wait?',
        impact: IMPACT[1],
      },
      null,
    )
  } else {
    featureHits.forEach(({ rule, hit }) => {
      const slug = rule.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'feature'
      pushDetected(
        {
          id: `feature-${slug}`,
          category: 'features',
          label: 'Feature',
          priority: 1,
          missingQuestion: 'Which features must work at launch?',
          unclearQuestion: `Is "${rule.label}" required at launch, and what does done look like for it?`,
          impact: IMPACT[1],
        },
        { value: rule.label, span: clauseAround(rawText, hit.start, hit.end), status: 'confirmed' },
      )
    })
  }

  for (const key of [
    'platform',
    'budget',
    'revisions',
    'region',
    'devices',
    'deadline',
    'copy',
    'imagery',
    'brand',
    'hosting',
    'maintenance',
    'signoff',
    'acceptance',
    'success',
  ]) {
    const slot = SLOTS[key]
    const detect = DETECTORS[key]
    if (!slot || !detect) continue
    if (key === 'region' && detect(rawText) === null) continue
    pushDetected(slot, detect(rawText))
  }

  for (const term of vagueInternal) {
    if (coveredVague.has(term.id)) continue
    pushQuestion(
      takeId(`q-${term.id}`),
      term.priority,
      'vague_terms',
      term.phrase,
      term.suggestedQuestion,
      IMPACT[term.priority],
    )
  }

  const seen = new Set<string>()
  const deduped = questions.filter((question) => {
    const key = question.questionText.trim()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  deduped.sort(
    (a, b) => a.priority - b.priority || triggerIndex(rawText, a.triggerPhrase) - triggerIndex(rawText, b.triggerPhrase),
  )

  return sanitizeParsingResult({
    rawText,
    items,
    vagueTerms: vagueInternal.map(publicVague),
    questions: deduped,
  })
}
