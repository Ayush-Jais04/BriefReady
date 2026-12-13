import { NextResponse } from 'next/server'
import { MAX_RAW_TEXT_LENGTH } from '@/lib/briefEngine'
import { buildDeterministicMergeFallback, type MergeUpdate } from '@/lib/mergeFallback'
import { findExactOrClosestSpan, validateSpan } from '@/lib/spanValidator'
import type { BriefItem, ClientQuestion } from '@/types/brief'

const GEMINI_TIMEOUT_MS = 12_000

const SYSTEM_INSTRUCTION = `You are BriefReady's strict zero-assumption client-reply merge engine.
You are given:
1. currentItems: the current structured project brief items (some confirmed, some unclear/missing/conflict).
2. currentQuestions: the open clarification questions.
3. replyText: a follow-up reply from the client.

RULES:
1. ONLY update an item if replyText explicitly provides the answer or clarification.
2. NEVER overwrite an already "confirmed" item unless the client explicitly states a change in replyText.
3. NEVER invent or assume unstated details — items not addressed in replyText must NOT appear in "updates".
4. For every updated item, output:
   - "itemId": exact id from currentItems
   - "newStatus": "confirmed" or "unclear"
   - "newValue": concise extracted value
   - "replyQuote": { "start": number, "end": number, "text": string } copied VERBATIM from replyText where replyText.slice(start, end) === text
5. Output "resolvedQuestionIds": array of question IDs from currentQuestions that are answered by replyText.

Return ONLY valid JSON matching the schema.`

const MERGE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    updates: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          itemId: { type: 'STRING' },
          newStatus: { type: 'STRING', enum: ['confirmed', 'unclear'] },
          newValue: { type: 'STRING' },
          replyQuote: {
            type: 'OBJECT',
            properties: {
              start: { type: 'INTEGER' },
              end: { type: 'INTEGER' },
              text: { type: 'STRING' },
            },
            required: ['start', 'end', 'text'],
          },
        },
        required: ['itemId', 'newStatus', 'newValue', 'replyQuote'],
      },
    },
    resolvedQuestionIds: {
      type: 'ARRAY',
      items: { type: 'STRING' },
    },
  },
  required: ['updates', 'resolvedQuestionIds'],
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

  if (typeof body !== 'object' || body === null) {
    return NextResponse.json({ error: 'Request body must be an object.' }, { status: 400 })
  }

  const record = body as {
    currentItems?: unknown
    currentQuestions?: unknown
    replyText?: unknown
  }

  if (!Array.isArray(record.currentItems)) {
    return NextResponse.json({ error: 'currentItems must be an array.' }, { status: 400 })
  }
  if (typeof record.replyText !== 'string' || record.replyText.trim().length === 0) {
    return NextResponse.json({ error: 'replyText must be a non-empty string.' }, { status: 400 })
  }
  if (record.replyText.length > MAX_RAW_TEXT_LENGTH) {
    return NextResponse.json(
      { error: `replyText exceeds maximum length of ${MAX_RAW_TEXT_LENGTH} characters.` },
      { status: 413 },
    )
  }

  const currentItems = record.currentItems as BriefItem[]
  const currentQuestions = Array.isArray(record.currentQuestions)
    ? (record.currentQuestions as ClientQuestion[])
    : []
  const replyText = record.replyText

  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    return NextResponse.json(buildDeterministicMergeFallback(currentItems, currentQuestions, replyText))
  }

  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-1.5-flash'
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
            parts: [
              {
                text: JSON.stringify({
                  currentItems,
                  currentQuestions,
                  replyText,
                }),
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: MERGE_RESPONSE_SCHEMA,
        },
      }),
      signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
    })

    if (!response.ok) {
      return NextResponse.json(buildDeterministicMergeFallback(currentItems, currentQuestions, replyText))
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
      return NextResponse.json(buildDeterministicMergeFallback(currentItems, currentQuestions, replyText))
    }

    const parsed = JSON.parse(stripCodeFences(textOutput)) as {
      updates?: unknown[]
      resolvedQuestionIds?: unknown[]
    }

    const validItemIds = new Set(currentItems.map((i) => i.id))
    const validQuestionIds = new Set(currentQuestions.map((q) => q.id))

    const updates: MergeUpdate[] = []
    for (const rawUpdate of Array.isArray(parsed.updates) ? parsed.updates : []) {
      if (typeof rawUpdate !== 'object' || rawUpdate === null) continue
      const u = rawUpdate as Record<string, unknown>
      if (typeof u.itemId !== 'string' || !validItemIds.has(u.itemId)) continue
      if (u.newStatus !== 'confirmed' && u.newStatus !== 'unclear') continue
      if (typeof u.newValue !== 'string' || u.newValue.trim().length === 0) continue
      if (typeof u.replyQuote !== 'object' || u.replyQuote === null) continue

      const rq = u.replyQuote as Record<string, unknown>
      if (typeof rq.text !== 'string') continue
      const startHint = typeof rq.start === 'number' ? Math.trunc(rq.start) : undefined
      const endHint = typeof rq.end === 'number' ? Math.trunc(rq.end) : undefined
      const verified = findExactOrClosestSpan(replyText, rq.text, startHint, endHint)
      if (!verified || !validateSpan(replyText, verified.text, verified.start, verified.end)) continue

      updates.push({
        itemId: u.itemId,
        newStatus: u.newStatus,
        newValue: u.newValue.trim(),
        replyQuote: verified,
      })
    }

    const resolvedQuestionIds = (Array.isArray(parsed.resolvedQuestionIds) ? parsed.resolvedQuestionIds : [])
      .filter((id): id is string => typeof id === 'string' && validQuestionIds.has(id))

    return NextResponse.json({
      updates,
      resolvedQuestionIds,
      isFallbackMode: false,
    })
  } catch {
    return NextResponse.json(buildDeterministicMergeFallback(currentItems, currentQuestions, replyText))
  }
}
