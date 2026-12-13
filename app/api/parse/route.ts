import { NextResponse } from 'next/server'
import { MAX_RAW_TEXT_LENGTH } from '@/lib/briefEngine'
import { crossCheckWithLocal } from '@/lib/crossCheck'
import { parseUntrustedResult } from '@/lib/spanValidator'

const GEMINI_TIMEOUT_MS = 12_000

const SYSTEM_INSTRUCTION = `You are BriefReady, a strict zero-assumption project intake parser.
Extract structured project brief items, vague terms, contradictory requirements, and prioritized client clarification questions from the provided raw client request.

RULES:
1. NEVER invent, guess, or assume unstated details. If a field is not mentioned in the text, set "value": null, "status": "missing", "citation": null.
2. Every non-missing item ("confirmed", "unclear", or "conflict") MUST include a verbatim "citation": { "start": number, "end": number, "text": string } where rawText.slice(start, end) === text.
3. Categories must be one of: "deliverables", "features", "constraints", "dates", "responsibilities", "vague_terms".
4. Include standard intake slots (Primary deliverable, Page / screen count, Launch features, Platform / CMS, Budget, Review rounds, Launch deadline, Website copy, Photography & images, Brand assets, Hosting & domain, Post-launch maintenance, Approval & sign-off, Acceptance criteria, Success metric, Device support) marking unmentioned ones as "missing".
5. Flag subjective/ambiguous words in "vagueTerms" with riskLevel ("high" | "medium" | "low") and exact verbatim span { start, end, text }.
6. Actively detect CONTRADICTORY REQUIREMENTS in the client request, such as:
   - Low budget / tight cost vs. complex or custom scope (e.g., "cheap" / "tight budget" vs. "fully custom" / "from scratch")
   - Aggressive timeline vs. heavy feature list (e.g., "ASAP" / "by Friday" vs. "full e-commerce + custom dashboard")
   - Technical or ownership contradictions (e.g., "no CMS / simple static site" vs. "team needs to edit products daily")
   For every detected contradiction:
   a) Emit a BriefItem with "status": "conflict", a clear "label" (e.g., "Scope vs. Budget Conflict"), "value" summarizing the clash, "riskLevel": "high", and "conflictPair": { "quoteA": SpanOffset, "quoteB": SpanOffset, "reason": string } containing both verbatim quotes.
   b) Automatically emit a corresponding ClientQuestion with "priority": 1 (Scope Blocker), "isConflict": true, "includedInEmail": true, and "triggerPhrase" citing both conflicting phrases.
7. Generate prioritized "questions" (priority 1 = Scope Blocker, 2 = Cost/Time Driver, 3 = Quality Definition).`

const SPAN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    start: { type: 'INTEGER' },
    end: { type: 'INTEGER' },
    text: { type: 'STRING' },
  },
  required: ['start', 'end', 'text'],
}

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          id: { type: 'STRING' },
          category: {
            type: 'STRING',
            enum: ['deliverables', 'features', 'constraints', 'dates', 'responsibilities', 'vague_terms'],
          },
          label: { type: 'STRING' },
          value: { type: 'STRING', nullable: true },
          status: { type: 'STRING', enum: ['confirmed', 'unclear', 'missing', 'conflict'] },
          citation: { ...SPAN_SCHEMA, nullable: true },
          conflictPair: {
            type: 'OBJECT',
            nullable: true,
            properties: {
              quoteA: SPAN_SCHEMA,
              quoteB: SPAN_SCHEMA,
              reason: { type: 'STRING' },
            },
            required: ['quoteA', 'quoteB', 'reason'],
          },
          riskLevel: { type: 'STRING', enum: ['high', 'medium', 'low'], nullable: true },
          reasoning: { type: 'STRING', nullable: true },
        },
        required: ['id', 'category', 'label', 'value', 'status', 'citation'],
      },
    },
    vagueTerms: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          id: { type: 'STRING' },
          phrase: { type: 'STRING' },
          span: SPAN_SCHEMA,
          riskLevel: { type: 'STRING', enum: ['high', 'medium', 'low'] },
          explanation: { type: 'STRING' },
          suggestedQuestion: { type: 'STRING' },
        },
        required: ['id', 'phrase', 'span', 'riskLevel', 'explanation', 'suggestedQuestion'],
      },
    },
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          id: { type: 'STRING' },
          priority: { type: 'INTEGER' },
          category: {
            type: 'STRING',
            enum: ['deliverables', 'features', 'constraints', 'dates', 'responsibilities', 'vague_terms'],
          },
          triggerPhrase: { type: 'STRING' },
          questionText: { type: 'STRING' },
          impactExplanation: { type: 'STRING' },
          includedInEmail: { type: 'BOOLEAN' },
          isConflict: { type: 'BOOLEAN', nullable: true },
        },
        required: ['id', 'priority', 'category', 'triggerPhrase', 'questionText', 'impactExplanation', 'includedInEmail'],
      },
    },
  },
  required: ['items', 'vagueTerms', 'questions'],
}

function stripCodeFences(text: string): string {
  const trimmed = text.trim()
  if (trimmed.startsWith('```')) {
    return trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  }
  return trimmed
}

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 })
  }

  const rawText =
    typeof body === 'object' && body !== null && 'rawText' in body
      ? (body as { rawText: unknown }).rawText
      : undefined

  if (typeof rawText !== 'string') {
    return NextResponse.json({ error: 'rawText must be a string.' }, { status: 400 })
  }
  if (rawText.trim().length === 0) {
    return NextResponse.json({ rawText, items: [], vagueTerms: [], questions: [], source: 'gemini', isFallbackMode: false })
  }
  if (rawText.length > MAX_RAW_TEXT_LENGTH) {
    return NextResponse.json(
      { error: `rawText exceeds maximum length of ${MAX_RAW_TEXT_LENGTH} characters.` },
      { status: 413 },
    )
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    return NextResponse.json({ error: 'GEMINI_API_KEY is missing or unavailable.' }, { status: 503 })
  }

  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash'
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: SYSTEM_INSTRUCTION }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: `RAW CLIENT REQUEST:\n${rawText}` }],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
        },
      }),
      signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
    })

    if (!response.ok) {
      return NextResponse.json(
        { error: `Gemini API returned status ${response.status}.` },
        { status: 502 },
      )
    }

    const payload = (await response.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string }>
        }
      }>
    }

    const textOutput = payload.candidates?.[0]?.content?.parts?.[0]?.text
    if (typeof textOutput !== 'string' || textOutput.trim().length === 0) {
      return NextResponse.json({ error: 'Gemini API returned an empty response.' }, { status: 502 })
    }

    const parsedJson: unknown = JSON.parse(stripCodeFences(textOutput))
    const sanitized = parseUntrustedResult(parsedJson, rawText)
    const checked = crossCheckWithLocal({ ...sanitized, source: 'gemini', isFallbackMode: false }, rawText)

    return NextResponse.json({
      ...checked,
      isFallbackMode: false,
    })
  } catch (error) {
    const isTimeout =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    return NextResponse.json(
      { error: isTimeout ? 'Gemini API request timed out.' : 'Failed to parse request with Gemini API.' },
      { status: isTimeout ? 504 : 502 },
    )
  }
}
