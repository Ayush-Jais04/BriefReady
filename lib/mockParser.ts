import { parseClientRequest } from './briefEngine'
import { validateSpan } from './spanValidator'
import type { ParsingResult } from '../types/brief'

export interface OfflineSample {
  id: 'bakery' | 'laundry'
  title: string
  description: string
  text: string
}

/**
 * Messy bakery-site request. Every citation the parser returns is an exact slice of this string.
 */
export const BAKERY_SAMPLE_TEXT = `Build a modern bakery site quickly.

We need a simple website that shows our menu and lets customers place pre-orders for cakes. Maybe a gallery of the cakes too. Not sure who writes the text, but I'll send photos. We already have a logo.

It has to be mobile friendly. We want it live before the holiday season. Budget is tight — something affordable, please.`

/**
 * Vague on-demand laundry app. Spans are computed from this text, not hardcoded guesses.
 */
export const LAUNDRY_SAMPLE_TEXT = `Need a simple e-commerce app, something like Uber for laundry, ASAP.

Must have online ordering, payments, and customer accounts, etc. Not sure which platform. You'll handle hosting. We want it live before the holiday season and the budget has to be cheap. Revisions are fine, but I don't know how many.`

export const OFFLINE_SAMPLES: readonly OfflineSample[] = [
  {
    id: 'bakery',
    title: 'Bakery site',
    description: 'Messy web design request: build a modern bakery site quickly.',
    text: BAKERY_SAMPLE_TEXT,
  },
  {
    id: 'laundry',
    title: 'Laundry app',
    description: 'Vague app request: a simple e-commerce app like Uber for laundry, ASAP.',
    text: LAUNDRY_SAMPLE_TEXT,
  },
]

export function isSampleId(value: string): value is OfflineSample['id'] {
  return value === 'bakery' || value === 'laundry'
}

export function getOfflineSample(id: OfflineSample['id']): OfflineSample {
  const sample = OFFLINE_SAMPLES.find((entry) => entry.id === id)
  if (!sample) {
    throw new Error(`Unknown sample "${id}".`)
  }
  return sample
}

function assertVerified(result: ParsingResult): ParsingResult {
  for (const item of result.items) {
    const citation = item.citation
    if (citation) {
      if (!validateSpan(result.rawText, citation.text, citation.start, citation.end)) {
        throw new Error(`Item "${item.id}" citation is not an exact slice of the source text.`)
      }
    } else if (item.status === 'confirmed' || item.status === 'unclear') {
      throw new Error(`Item "${item.id}" is ${item.status} without a citation.`)
    }
  }
  for (const term of result.vagueTerms) {
    if (!validateSpan(result.rawText, term.span.text, term.span.start, term.span.end)) {
      throw new Error(`Vague term "${term.id}" is not an exact slice of the source text.`)
    }
    if (term.phrase !== term.span.text) {
      throw new Error(`Vague term "${term.id}" phrase does not match its span.`)
    }
  }
  return result
}

/**
 * Offline parse used when no model API is configured.
 * Citations are slices of `rawText`, then rejected if they cannot be verified.
 */
export function parseOfflineRequest(rawText: string): ParsingResult {
  return assertVerified(parseClientRequest(rawText))
}

export function parseSample(id: OfflineSample['id']): ParsingResult {
  const sample = getOfflineSample(id)
  return parseOfflineRequest(sample.text)
}
