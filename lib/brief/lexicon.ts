import type { Priority, Risk, VagueKind } from './types'

interface VagueRule {
  kind: VagueKind
  risk: Risk
  patterns: string[]
}

export const VAGUE_RULES: VagueRule[] = [
  {
    kind: 'scope',
    risk: 'high',
    patterns: [
      'etc',
      'and so on',
      'everything',
      'all the usual',
      'standard features',
      'the usual stuff',
      'stuff like that',
      'things like that',
    ],
  },
  {
    kind: 'scope',
    risk: 'medium',
    patterns: ['simple', 'basic', 'lightweight', 'straightforward'],
  },
  {
    kind: 'time',
    risk: 'high',
    patterns: [
      'asap',
      'as soon as possible',
      'quickly',
      'quick',
      'soon',
      'urgent(?:ly)?',
      'right away',
      'rush',
      'fast',
    ],
  },
  {
    kind: 'cost',
    risk: 'high',
    patterns: [
      'cheap',
      'affordable',
      'budget[- ]friendly',
      'inexpensive',
      'not too expensive',
      'reasonabl(?:e|y priced)',
      'tight',
    ],
  },
  {
    kind: 'performance',
    risk: 'medium',
    patterns: ['fast[- ]loading', 'loads? fast', 'lightning fast', 'snappy'],
  },
  {
    kind: 'aesthetic',
    risk: 'medium',
    patterns: [
      'modern',
      'sleek',
      'clean',
      'fresh',
      'minimal(?:ist)?',
      'elegant',
      'premium',
      'professional',
      'nice',
      'good[- ]looking',
      'beautiful',
      'pops?',
      'eye[- ]catching',
      'unique',
      'stylish',
      'high[- ]end',
      'polished',
      'cool',
    ],
  },
  {
    kind: 'usability',
    risk: 'medium',
    patterns: ['user[- ]friendly', 'easy to use', 'easy to navigate', 'intuitive', 'seamless'],
  },
  {
    kind: 'seo',
    risk: 'medium',
    patterns: ['seo[- ]friendly', 'seo[- ]optimi[sz]ed', 'good seo', 'rank (?:well|high)'],
  },
  {
    kind: 'hedge',
    risk: 'medium',
    patterns: [
      'maybe',
      'probably',
      'perhaps',
      'kind of',
      'sort of',
      'something like',
      'some kind of',
      'not sure',
      'ideally',
      'if possible',
      'flexible',
    ],
  },
  {
    kind: 'quantity',
    risk: 'low',
    patterns: ['some', 'a few', 'a couple(?: of)?', 'several', 'a bunch of', 'lots of', 'many', 'roughly', 'approximately', 'or so'],
  },
]

export const VAGUE_PRIORITY: Record<VagueKind, Priority> = {
  scope: 1,
  hedge: 1,
  time: 2,
  cost: 2,
  quantity: 2,
  seo: 2,
  aesthetic: 3,
  usability: 3,
  performance: 3,
}

export const VAGUE_REASON: Record<VagueKind, string> = {
  scope: 'Open-ended scope',
  hedge: 'Not a firm commitment',
  time: 'No concrete date',
  cost: 'No budget figure',
  quantity: 'No exact quantity',
  seo: 'No measurable SEO goal',
  aesthetic: 'Subjective style',
  usability: 'No usability criteria',
  performance: 'No performance target',
}

export function vagueQuestion(kind: VagueKind, term: string, quote: string): string {
  switch (kind) {
    case 'aesthetic':
      return `When you say "${term}", which 2–3 existing websites capture the look you want, and what specifically do you like about each?`
    case 'scope':
      return term.toLowerCase().startsWith('etc') || term.length > 10
        ? `Could you list every item you meant by "${term}"? Anything not listed will be treated as out of scope.`
        : `What does "${term}" include and exclude? Which features must be in the first version, and which can wait?`
    case 'usability':
      return `"${term}" means different things to different people. What tasks must a first-time visitor complete without help?`
    case 'time':
      return `You mentioned "${term}". What is the latest launch date that still works, and is a specific event driving it?`
    case 'cost':
      return `You described the budget as "${term}". What budget range have you set aside (e.g. under $3k, $3–8k, $8k+)?`
    case 'quantity':
      return `How many exactly? Please give a specific number for "${quote}".`
    case 'hedge':
      return `Is this a firm requirement or optional? Please confirm "${quote}" as in or out of scope.`
    case 'seo':
      return `Which search terms do you want to rank for, and is ongoing SEO work part of this project or only technical setup?`
    case 'performance':
      return `What load time is acceptable on a mobile connection (e.g. under 2 seconds)?`
  }
}
