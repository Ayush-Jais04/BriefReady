import { VAGUE_PRIORITY, VAGUE_REASON, VAGUE_RULES, vagueQuestion } from './lexicon'
import type {
  BriefAnalysis,
  BriefItem,
  BriefSection,
  Citation,
  ClientQuestion,
  Priority,
  SectionId,
  SpanOffset,
  Status,
  VagueTerm,
} from './types'

const MAX_QUOTE = 120

export const SECTION_META: Record<SectionId, { title: string; description: string }> = {
  deliverables: { title: 'Deliverables', description: 'What is being produced' },
  features: { title: 'Features & Scope', description: 'What it must do at launch' },
  content: { title: 'Content Ownership', description: 'Who supplies copy, images, and brand assets' },
  timeline: { title: 'Timeline & Deadline', description: 'Dates, budget, and review rounds' },
  responsibilities: { title: 'Responsibilities', description: 'Hosting, upkeep, and sign-off' },
  done: { title: 'Definition of Done', description: 'How completion and success are judged' },
}

const SECTION_ORDER: SectionId[] = ['deliverables', 'features', 'content', 'timeline', 'responsibilities', 'done']

/* ---------------------------------- spans --------------------------------- */

function isBoundary(text: string, i: number) {
  const ch = text[i]
  if (ch === '\n' || ch === ';' || ch === '!' || ch === '?') return true
  if (ch === '.') {
    const next = text[i + 1]
    return next === undefined || /\s/.test(next)
  }
  return false
}

const TRIM = /[\s"'“”‘’\-—–,:()]/

function trimSpan(text: string, start: number, end: number): SpanOffset {
  let s = start
  let e = end
  while (s < e && TRIM.test(text[s])) s++
  while (e > s && TRIM.test(text[e - 1])) e--
  return { start: s, end: e }
}

function clauseAround(text: string, start: number, end: number): Citation {
  let s = start
  while (s > 0 && !isBoundary(text, s - 1)) s--
  let e = end
  while (e < text.length && !isBoundary(text, e)) e++
  let span = trimSpan(text, s, e)

  // Independent clauses joined by ", and I'll…" / ", but we…" are cited separately.
  const soft = /,\s+(?:and|but|so)\s+(?:i|we|you|they|it|our|my|maybe|also)\b/gi
  soft.lastIndex = 0
  const clause = text.slice(span.start, span.end)
  let m: RegExpExecArray | null
  let left = span.start
  let right = span.end
  while ((m = soft.exec(clause)) !== null) {
    const commaAt = span.start + m.index
    if (commaAt + 1 <= start) left = commaAt + 1
    else if (commaAt >= end && commaAt < right) right = commaAt
  }
  span = trimSpan(text, left, right)

  if (span.end - span.start > MAX_QUOTE) {
    let cs = start
    while (cs > span.start && text[cs - 1] !== ',') cs--
    let ce = end
    while (ce < span.end && text[ce] !== ',') ce++
    span = trimSpan(text, cs, ce)
  }

  if (span.end - span.start > MAX_QUOTE) {
    let ws = Math.max(span.start, start - 45)
    let we = Math.min(span.end, end + 45)
    while (ws > span.start && !/\s/.test(text[ws - 1])) ws--
    while (we < span.end && !/\s/.test(text[we])) we++
    span = trimSpan(text, ws, we)
  }

  return { quote: text.slice(span.start, span.end), span }
}

interface Hit {
  start: number
  end: number
  match: string
}

function findAll(text: string, source: string): Hit[] {
  const re = new RegExp(source, 'gi')
  const hits: Hit[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex++
      continue
    }
    hits.push({ start: m.index, end: m.index + m[0].length, match: m[0] })
  }
  return hits
}

const findFirst = (text: string, source: string): Hit | null => findAll(text, source)[0] ?? null

/* ------------------------------- vague terms ------------------------------ */

function detectVagueTerms(text: string): VagueTerm[] {
  const candidates: Omit<VagueTerm, 'id'>[] = []
  for (const rule of VAGUE_RULES) {
    for (const pattern of rule.patterns) {
      for (const hit of findAll(text, `\\b${pattern}(?![\\w'-])`)) {
        candidates.push({ term: hit.match, kind: rule.kind, risk: rule.risk, span: { start: hit.start, end: hit.end } })
      }
    }
  }

  candidates.sort((a, b) => b.span.end - b.span.start - (a.span.end - a.span.start) || a.span.start - b.span.start)
  const accepted: Omit<VagueTerm, 'id'>[] = []
  for (const c of candidates) {
    const overlaps = accepted.some((a) => c.span.start < a.span.end && a.span.start < c.span.end)
    if (!overlaps) accepted.push(c)
  }

  return accepted
    .sort((a, b) => a.span.start - b.span.start)
    .map((v) => ({ ...v, id: `vague-${v.span.start}-${v.span.end}` }))
}

/* --------------------------------- helpers -------------------------------- */

const CLIENT_OWNER =
  /\b(?:we|i|our (?:team|photographer|designer|staff|copywriter)|my (?:team|partner|photographer|wife|husband|daughter|son|staff))\b[^.!?;\n]{0,40}?\b(?:provide|send|supply|write|take|shoot|have|has|own|handle|create|design|cover|manage|deliver|will)\b|\b(?:already have|ourselves|myself)\b/i
const AGENCY_OWNER =
  /\b(?:you|your team|agency)\b[^.!?;\n]{0,40}?\b(?:provide|write|take|shoot|handle|create|design|set ?up|manage|source|cover|will|need|do)\b/i

function ownerOf(quote: string): 'client' | 'agency' | null {
  if (AGENCY_OWNER.test(quote)) return 'agency'
  if (CLIENT_OWNER.test(quote)) return 'client'
  return null
}

const OWNER_LABEL = { client: 'Client to provide', agency: 'Agency to provide' } as const

const NUMBER_WORDS = '\\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty'

interface SlotSpec {
  id: string
  section: SectionId
  label: string
  priority: Priority
  missingQuestion: string
  deliverable?: boolean
}

interface SlotResult {
  value: string
  citation: Citation
  forceStatus?: Status
  note?: string
}

/* ------------------------------ slot catalog ------------------------------ */

const DELIVERABLE_RULES: { label: string; pattern: string; skipIfOwned?: boolean }[] = [
  { label: 'E-commerce storefront', pattern: 'online (?:store|shop)|e-?commerce(?: (?:site|store))?|web ?shop|shopify store' },
  { label: 'Website', pattern: 'web ?site|landing page' },
  { label: 'Mobile app', pattern: 'mobile app|ios app|android app' },
  { label: 'Web app / portal', pattern: 'web app|customer portal|client portal|dashboard' },
  { label: 'Logo / brand identity', pattern: 'logo|branding|brand identity|style guide', skipIfOwned: true },
]

const FEATURE_RULES: { label: string; pattern: string }[] = [
  { label: 'Online ordering', pattern: 'online ordering|order online|place (?:pre-?)?orders?|pre-?orders?' },
  { label: 'Cart & checkout', pattern: 'shopping cart|cart|checkout|check out' },
  { label: 'Payments', pattern: 'payments?|pay online|stripe|paypal|apple pay|credit cards?' },
  { label: 'Booking / reservations', pattern: 'booking|reservations?|appointments?' },
  { label: 'Menu display', pattern: 'menu' },
  { label: 'Contact form', pattern: 'contact form|inquiry form|enquiry form|quote form' },
  { label: 'Product catalog', pattern: 'product (?:catalog|catalogue|pages?|listings?)|catalog' },
  { label: 'Inventory management', pattern: 'inventory|stock levels' },
  { label: 'Gallery', pattern: 'gallery|image carousel|slideshow' },
  { label: 'Blog', pattern: 'blog' },
  { label: 'Newsletter signup', pattern: 'newsletter|email (?:list|signup|sign-up)|mailing list' },
  { label: 'Customer accounts', pattern: 'log ?in|user accounts?|customer accounts?|sign[- ]?in|membership' },
  { label: 'Search & filters', pattern: 'search|filters?|filtering' },
  { label: 'Reviews', pattern: 'reviews?|testimonials?|ratings?' },
  { label: 'Delivery / pickup', pattern: 'shipping|local pickup|pick-?up|home delivery' },
  { label: 'Discount codes', pattern: 'discount(?: codes?)?|coupons?|promo codes?' },
  { label: 'Subscriptions', pattern: 'subscriptions?' },
  { label: 'Map & opening hours', pattern: 'map|directions|opening hours|store hours' },
  { label: 'Social integration', pattern: '(?:instagram|facebook|tiktok|social media) (?:feed|integration|links?|icons?)' },
  { label: 'Multilingual', pattern: 'multilingual|multiple languages|translations?' },
  { label: 'Analytics', pattern: 'analytics|tracking' },
  { label: 'Self-editing (CMS)', pattern: 'cms|admin panel|update (?:it|the site|the menu|prices|content) (?:myself|ourselves)' },
  { label: 'SEO', pattern: 'seo' },
]

const PLATFORM_PATTERN = 'shopify|wordpress|woocommerce|wix|squarespace|webflow|next\\.?js|react|framer'

const DATE_PATTERN = [
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.? \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?',
  '\\d{1,2}(?:st|nd|rd|th)? (?:of )?(?:january|february|march|april|may|june|july|august|september|october|november|december)',
  'by (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)',
  `(?:in|within) (?:${NUMBER_WORDS}) (?:days?|weeks?|months?)`,
  `(?:${NUMBER_WORDS}) (?:days?|weeks?|months?)`,
  'end of (?:the )?(?:month|week|quarter|year)',
  'q[1-4]',
  '\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?',
  '(?:the )?(?:christmas|black friday|thanksgiving|valentine\'?s(?: day)?|easter|holiday season|holidays)',
].join('|')

const LAUNCH_CONTEXT = /\b(?:launch|live|deadline|due|ready|go[- ]live|done|finished|complete|open)\b/i
const MONEY_PATTERN = '(?:\\$|€|£)\\s?\\d[\\d,.]*\\s?k?|\\b\\d+(?:\\.\\d+)?\\s?k\\b|\\b\\d[\\d,]*\\s?(?:dollars|usd|eur|gbp)'

const PAGE_NAMES = ['home', 'about', 'contact', 'services', 'faq', 'shop', 'gallery', 'blog', 'pricing', 'team', 'menu']

const SLOTS: Record<string, SlotSpec> = {
  primary: {
    id: 'deliverable-primary',
    section: 'deliverables',
    label: 'Primary deliverable',
    priority: 1,
    deliverable: true,
    missingQuestion: 'What exactly are we delivering — a website, an online store, an app, or something else?',
  },
  pages: {
    id: 'deliverable-pages',
    section: 'deliverables',
    label: 'Page / screen count',
    priority: 1,
    deliverable: true,
    missingQuestion: 'How many pages or screens do you need, and what are they called (e.g. Home, About, Menu, Contact)?',
  },
  features: {
    id: 'features-core',
    section: 'features',
    label: 'Launch features',
    priority: 1,
    deliverable: true,
    missingQuestion: 'Which features must work at launch (e.g. contact form, online ordering, booking, payments)?',
  },
  platform: {
    id: 'features-platform',
    section: 'features',
    label: 'Platform / CMS',
    priority: 2,
    missingQuestion: 'Do you have a preferred platform (Shopify, WordPress, Webflow, custom), or should we recommend one?',
  },
  copy: {
    id: 'content-copy',
    section: 'content',
    label: 'Website copy',
    priority: 2,
    missingQuestion: 'Who will write the website copy — your team, or should copywriting be included in our scope?',
  },
  imagery: {
    id: 'content-imagery',
    section: 'content',
    label: 'Photography & images',
    priority: 2,
    missingQuestion: 'Who supplies photography? Do you have existing photos, or do we need to arrange a shoot or stock imagery?',
  },
  brand: {
    id: 'content-brand',
    section: 'content',
    label: 'Brand assets',
    priority: 2,
    missingQuestion: 'Do you have a logo, brand colors, and fonts we should use, or is branding part of this project?',
  },
  deadline: {
    id: 'timeline-deadline',
    section: 'timeline',
    label: 'Launch deadline',
    priority: 2,
    missingQuestion: 'What is your target launch date, and is it fixed or flexible?',
  },
  budget: {
    id: 'timeline-budget',
    section: 'timeline',
    label: 'Budget',
    priority: 2,
    missingQuestion: 'What budget range have you allocated for this project?',
  },
  revisions: {
    id: 'timeline-revisions',
    section: 'timeline',
    label: 'Review rounds',
    priority: 2,
    missingQuestion: 'How many rounds of design revisions do you expect before sign-off?',
  },
  hosting: {
    id: 'resp-hosting',
    section: 'responsibilities',
    label: 'Hosting & domain',
    priority: 2,
    missingQuestion: 'Who will purchase and manage the domain and hosting?',
  },
  maintenance: {
    id: 'resp-maintenance',
    section: 'responsibilities',
    label: 'Post-launch maintenance',
    priority: 2,
    missingQuestion: 'After launch, who maintains the site? Do you need an ongoing support plan?',
  },
  signoff: {
    id: 'resp-signoff',
    section: 'responsibilities',
    label: 'Approval & sign-off',
    priority: 3,
    missingQuestion: 'Who has final approval on designs and launch, and how quickly can they turn around feedback?',
  },
  acceptance: {
    id: 'done-acceptance',
    section: 'done',
    label: 'Acceptance criteria',
    priority: 3,
    missingQuestion: 'What has to be true for you to consider the project finished and ready to launch?',
  },
  success: {
    id: 'done-success',
    section: 'done',
    label: 'Success metric',
    priority: 3,
    missingQuestion: 'How will you measure success after launch (e.g. orders per week, conversion rate)?',
  },
  devices: {
    id: 'done-devices',
    section: 'done',
    label: 'Device support',
    priority: 3,
    missingQuestion: 'Which devices and browsers must the site support?',
  },
}

/* ------------------------------- detectors -------------------------------- */

function ownershipSlot(text: string, pattern: string): SlotResult | null {
  const hit = findFirst(text, `\\b(?:${pattern})\\b`)
  if (!hit) return null
  const citation = clauseAround(text, hit.start, hit.end)
  const owner = ownerOf(citation.quote)
  if (!owner) {
    return { value: 'Mentioned — owner not stated', citation, forceStatus: 'unclear', note: 'Ownership not stated' }
  }
  return { value: OWNER_LABEL[owner], citation }
}

function presenceSlot(text: string, pattern: string, value: (hit: Hit) => string): SlotResult | null {
  const hit = findFirst(text, `\\b(?:${pattern})\\b`)
  if (!hit) return null
  return { value: value(hit), citation: clauseAround(text, hit.start, hit.end) }
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const DETECTORS: Record<string, (text: string) => SlotResult | null> = {
  pages(text) {
    const count = findFirst(text, `\\b(?:${NUMBER_WORDS})\\s+(?:[a-z]+\\s+)?(?:pages?|screens?)\\b`)
    if (count) return { value: capitalize(count.match), citation: clauseAround(text, count.start, count.end) }

    const named = PAGE_NAMES.map((name) => ({ name, hit: findFirst(text, `\\b${name}(?: page)?\\b(?=[^.!?;\\n]*\\bpages?\\b)|\\b${name} page\\b`) }))
      .filter((n): n is { name: string; hit: Hit } => n.hit !== null)
      .sort((a, b) => a.hit.start - b.hit.start)
    if (named.length >= 2) {
      const first = named[0].hit
      return {
        value: named.map((n) => capitalize(n.name)).join(', '),
        citation: clauseAround(text, first.start, named[named.length - 1].hit.end),
      }
    }

    const loose = findFirst(text, '\\b(?:pages?|screens?)\\b')
    if (loose) {
      return {
        value: 'Pages mentioned — count not stated',
        citation: clauseAround(text, loose.start, loose.end),
        forceStatus: 'unclear',
        note: 'No page count',
      }
    }
    return null
  },
  platform: (text) => presenceSlot(text, PLATFORM_PATTERN, (h) => capitalize(h.match)),
  copy: (text) => ownershipSlot(text, 'copy|copywriting|text|wording|descriptions?|written content|write-?ups?'),
  imagery: (text) => ownershipSlot(text, 'photos?|photography|photographer|images?|pictures?|product shots?'),
  brand: (text) => ownershipSlot(text, 'logo|brand colou?rs?|brand fonts?|brand guidelines?|style guide|branding'),
  deadline(text) {
    const hits = findAll(text, `\\b(?:${DATE_PATTERN})\\b`)
    if (hits.length) {
      const preferred = hits.find((h) => LAUNCH_CONTEXT.test(clauseAround(text, h.start, h.end).quote)) ?? hits[0]
      return { value: capitalize(preferred.match), citation: clauseAround(text, preferred.start, preferred.end) }
    }
    const vague = findFirst(text, '\\b(?:asap|as soon as possible|quickly|soon|urgent(?:ly)?|right away|rush)\\b')
    if (vague) {
      return {
        value: 'No date given',
        citation: clauseAround(text, vague.start, vague.end),
        forceStatus: 'unclear',
        note: 'No concrete date',
      }
    }
    return null
  },
  budget(text) {
    const money = findFirst(text, MONEY_PATTERN)
    if (money) return { value: money.match.trim(), citation: clauseAround(text, money.start, money.end) }
    const vague = findFirst(text, '\\b(?:budget|cheap|affordable|inexpensive|low[- ]cost|not too expensive)\\b')
    if (vague) {
      return {
        value: 'No figure given',
        citation: clauseAround(text, vague.start, vague.end),
        forceStatus: 'unclear',
        note: 'No budget figure',
      }
    }
    return null
  },
  revisions(text) {
    const count = findFirst(text, `\\b(?:${NUMBER_WORDS}) (?:rounds?|revisions?)\\b`)
    if (count) return { value: capitalize(count.match), citation: clauseAround(text, count.start, count.end) }
    const loose = findFirst(text, '\\b(?:revisions?|feedback rounds?|changes)\\b')
    if (loose) {
      return {
        value: 'Mentioned — count not stated',
        citation: clauseAround(text, loose.start, loose.end),
        forceStatus: 'unclear',
        note: 'No revision limit',
      }
    }
    return null
  },
  hosting: (text) => ownershipSlot(text, 'hosting|hosted|domain|dns'),
  maintenance: (text) =>
    presenceSlot(text, 'maintenance|maintain|retainer|support plan|ongoing support', (h) =>
      /retainer/i.test(h.match) ? 'Ongoing retainer' : 'Ongoing maintenance requested',
    ),
  signoff(text) {
    const hit = findFirst(text, '\\b(?:approve|approval|sign[- ]?off|signs off|final say|decision[- ]maker)\\b')
    if (!hit) return null
    const citation = clauseAround(text, hit.start, hit.end)
    const who = /\b(?:[Mm]y|[Oo]ur) [a-z]+(?: [a-z]+)?(?: [A-Z][a-z]+)?/.exec(citation.quote)
    return { value: who ? `Approver: ${who[0]}` : 'Approval step mentioned', citation }
  },
  acceptance: (text) =>
    presenceSlot(
      text,
      'done when|complete when|finished when|ready when|acceptance criteria|must (?:work|load|be able)|should be able to',
      () => 'Criteria stated',
    ),
  success(text) {
    const hit = findFirst(
      text,
      '\\b(?:success|increase|grow|boost|more (?:orders|sales|customers|leads|bookings)|conversion(?: rate)?|traffic)\\b',
    )
    if (!hit) return null
    const citation = clauseAround(text, hit.start, hit.end)
    const metric = /\d+(?:\.\d+)?\s?%|\b\d+\s?(?:orders|sales|leads|bookings|visitors|customers)\b/i.exec(citation.quote)
    if (metric) return { value: metric[0], citation }
    return { value: 'Goal stated — no target number', citation, forceStatus: 'unclear', note: 'No measurable target' }
  },
  devices: (text) =>
    presenceSlot(text, 'mobile[- ]friendly|responsive|works? on (?:phones|mobile)|mobile[- ]first', () => 'Mobile-responsive'),
}

/* --------------------------------- analyze -------------------------------- */

function unclearQuestionFor(fallback: string, citation: Citation, note?: string): string {
  if (note === 'Ownership not stated') {
    return `You mentioned "${citation.quote}" but not who provides it. Will your team supply this, or should it be included in our scope?`
  }
  if (note === 'No measurable target') {
    return `You mentioned "${citation.quote}". What specific number would count as success, and by when?`
  }
  return fallback
}

export function analyzeRequest(rawText: string): BriefAnalysis {
  const text = rawText
  const vagueTerms = text.trim() ? detectVagueTerms(text) : []

  const vagueWithin = (span: SpanOffset) =>
    vagueTerms.filter((v) => v.span.start >= span.start && v.span.end <= span.end).map((v) => v.id)

  const items: BriefItem[] = []
  const questions: ClientQuestion[] = []
  const usedVague = new Set<string>()
  const questionedKinds = new Map<string, VagueTerm['kind'] | null>()

  const pushItem = (
    spec: Pick<SlotSpec, 'section' | 'label'> & { id: string; deliverable?: boolean },
    result: SlotResult | null,
    priority: Priority,
    missingQuestion: string,
  ) => {
    if (!result) {
      items.push({
        id: spec.id,
        section: spec.section,
        label: spec.label,
        value: null,
        status: 'missing',
        citation: null,
        vagueTermIds: [],
        deliverable: Boolean(spec.deliverable),
      })
      questions.push({ id: `q-${spec.id}`, priority, question: missingQuestion, itemId: spec.id, vagueTermId: null, trigger: null })
      return
    }

    const vagueIds = vagueWithin(result.citation.span)
    const status: Status = result.forceStatus ?? (vagueIds.length ? 'unclear' : 'confirmed')
    const firstVague = vagueTerms.find((v) => v.id === vagueIds[0])
    const note =
      result.note ??
      (vagueIds.length
        ? `${VAGUE_REASON[firstVague!.kind]}: ${vagueIds.map((id) => `"${vagueTerms.find((v) => v.id === id)!.term}"`).join(', ')}`
        : undefined)

    items.push({
      id: spec.id,
      section: spec.section,
      label: spec.label,
      value: result.value,
      status,
      citation: result.citation,
      vagueTermIds: vagueIds,
      note,
      deliverable: Boolean(spec.deliverable),
    })

    if (status !== 'unclear') return

    const ownershipOrMetric = result.note === 'Ownership not stated' || result.note === 'No measurable target'
    if (firstVague && !ownershipOrMetric) {
      usedVague.add(firstVague.id)
      questionedKinds.set(spec.id, firstVague.kind)
      questions.push({
        id: `q-${spec.id}`,
        priority: VAGUE_PRIORITY[firstVague.kind],
        question: vagueQuestion(firstVague.kind, firstVague.term, result.citation.quote),
        itemId: spec.id,
        vagueTermId: firstVague.id,
        trigger: result.citation,
      })
      return
    }

    questionedKinds.set(spec.id, null)
    questions.push({
      id: `q-${spec.id}`,
      priority,
      question: unclearQuestionFor(missingQuestion, result.citation, result.note),
      itemId: spec.id,
      vagueTermId: null,
      trigger: result.citation,
    })
  }

  if (text.trim()) {
    // Deliverables
    const deliverableHits: { label: string; hit: Hit }[] = []
    for (const rule of DELIVERABLE_RULES) {
      const hit = findFirst(text, `\\b(?:${rule.pattern})\\b`)
      if (!hit) continue
      if (rule.skipIfOwned && ownerOf(clauseAround(text, hit.start, hit.end).quote) === 'client') continue
      const sameClause = deliverableHits.some(
        (d) => clauseAround(text, d.hit.start, d.hit.end).span.start === clauseAround(text, hit.start, hit.end).span.start,
      )
      if (rule.label === 'Website' && sameClause) continue
      deliverableHits.push({ label: rule.label, hit })
    }
    if (deliverableHits.length === 0) {
      pushItem(SLOTS.primary, null, SLOTS.primary.priority, SLOTS.primary.missingQuestion)
    } else {
      deliverableHits
        .sort((a, b) => a.hit.start - b.hit.start)
        .forEach(({ label, hit }, i) => {
          pushItem(
            { id: `deliverable-${i}`, section: 'deliverables', label: i === 0 ? 'Primary deliverable' : 'Additional deliverable', deliverable: true },
            { value: label, citation: clauseAround(text, hit.start, hit.end) },
            1,
            SLOTS.primary.missingQuestion,
          )
        })
    }
    pushItem(SLOTS.pages, DETECTORS.pages(text), SLOTS.pages.priority, SLOTS.pages.missingQuestion)

    // Features
    const featureHits = FEATURE_RULES.map((rule) => ({ rule, hit: findFirst(text, `\\b(?:${rule.pattern})\\b`) }))
      .filter((f): f is { rule: (typeof FEATURE_RULES)[number]; hit: Hit } => f.hit !== null)
      .sort((a, b) => a.hit.start - b.hit.start)
    if (featureHits.length === 0) {
      pushItem(SLOTS.features, null, SLOTS.features.priority, SLOTS.features.missingQuestion)
    } else {
      featureHits.forEach(({ rule, hit }) => {
        const slug = rule.label.toLowerCase().replace(/[^a-z]+/g, '-')
        pushItem(
          { id: `feature-${slug}`, section: 'features', label: 'Feature', deliverable: true },
          { value: rule.label, citation: clauseAround(text, hit.start, hit.end) },
          1,
          SLOTS.features.missingQuestion,
        )
      })
    }

    for (const key of ['platform', 'copy', 'imagery', 'brand', 'deadline', 'budget', 'revisions', 'hosting', 'maintenance', 'signoff', 'acceptance', 'success', 'devices']) {
      const spec = SLOTS[key]
      pushItem(spec, DETECTORS[key](text), spec.priority, spec.missingQuestion)
    }

    // Vague terms not covered by any unclear item still need an answer.
    for (const v of vagueTerms) {
      if (usedVague.has(v.id)) continue
      const containing = items.filter((it) => it.vagueTermIds.includes(v.id))
      const redundant = containing.some(
        (it) =>
          questionedKinds.has(it.id) &&
          (v.kind === 'hedge' || v.kind === 'quantity' || questionedKinds.get(it.id) === v.kind),
      )
      if (redundant) continue
      const citation = clauseAround(text, v.span.start, v.span.end)
      const owner = containing[0]
      questions.push({
        id: `q-${v.id}`,
        priority: VAGUE_PRIORITY[v.kind],
        question: vagueQuestion(v.kind, v.term, citation.quote),
        itemId: owner?.id ?? null,
        vagueTermId: v.id,
        trigger: citation,
      })
    }
  }

  const seen = new Set<string>()
  const dedupedQuestions = questions
    .filter((q) => {
      if (seen.has(q.question)) return false
      seen.add(q.question)
      return true
    })
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        (a.trigger?.span.start ?? Number.MAX_SAFE_INTEGER) - (b.trigger?.span.start ?? Number.MAX_SAFE_INTEGER),
    )

  const sections: BriefSection[] = SECTION_ORDER.map((id) => ({
    id,
    ...SECTION_META[id],
    items: items.filter((it) => it.section === id),
  }))

  const counts: Record<Status, number> = { confirmed: 0, unclear: 0, conflict: 0, missing: 0 }
  for (const it of items) counts[it.status]++

  return { sections, items, vagueTerms, questions: dedupedQuestions, counts }
}
