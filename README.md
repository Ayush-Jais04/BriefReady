# BriefReady — Deterministic Project Intake Engine

> **Round 2 Submission Repository**  
> *Transforming messy, ambiguous client requests into source-cited, structured project briefs with zero unverified assumptions.*

---

## Executive Summary & Problem Overview

- **The Core Problem:** Freelancers and small agencies routinely receive project inquiries via Slack, WhatsApp, or email that omit critical specifications—page counts, platform constraints, deadlines, content ownership, revision limits, and definitions of done.
- **The Assumption Trap:** Standard summarization tools and manual intake workflows frequently infer or fabricate unstated details, causing scope creep, unbilled revision cycles, and client misalignment.
- **The BriefReady Solution:** BriefReady enforces a strict **"No-Assumption" engine**. It parses raw client text into structured brief sections, classifies every requirement as **Confirmed**, **Unclear**, or **Missing**, attaches verbatim source citations with exact character offsets (`start`–`end`), flags vague terminology (e.g., *"modern"*, *"ASAP"*, *"affordable"*, *"etc."*), and generates prioritized clarification questions (Priority 1 Scope Blockers, Priority 2 Cost Drivers, Priority 3 Quality Definitions). Unmentioned fields are never guessed and render explicitly as *"To be confirmed"*.

---

## Architecture & System Data Flow

```text
[ Raw Client Request Text ]
            │
            ▼
┌───────────────────────────────────────────────────────────┐
│ Deterministic Intake & Lexicon Engine                     │
│ ├─ lib/brief/analyze.ts & lib/brief/lexicon.ts (Live UI)  │
│ ├─ lib/briefEngine.ts (Rule-based slot & vague detector)  │
│ └─ app/api/parse/route.ts (GEMINI_API_KEY env endpoint)   │
└───────────────────────────┬───────────────────────────────┘
                            │
                            ▼
┌───────────────────────────────────────────────────────────┐
│ Span Verification & Sanitization Layer                    │
│ ├─ lib/spanValidator.ts (validateSpan / sanitizeParsing)  │
│ ├─ Verifies rawText.slice(start, end) === quote           │
│ └─ Drops or invalidates ungrounded / hallucinated quotes  │
└───────────────────────────┬───────────────────────────────┘
                            │
                            ▼
┌───────────────────────────────────────────────────────────┐
│ Dual-Panel Interactive Studio UI (components/brief/*)     │
│ ├─ Left: RequestPanel with inline segment/vague highlights│
│ └─ Right: Tabbed Brief Overview / Deliverables / Q&A      │
│           + Markdown brief & client email exporters       │
└───────────────────────────────────────────────────────────┘
```

### Key Technical Decisions

1. **Verbatim Span Verification (`lib/spanValidator.ts`)**: Enforces strict citation grounding via `validateSpan(rawText, quote, start, end)` (`rawText.slice(start, end) === quote`) and `findExactOrClosestSpan` / `parseUntrustedResult`. Any unverified quote or item lacking a valid source slice is stripped or downgraded to `missing` with `INVALID_CITATION_REASON`, preventing quote hallucination.
2. **Zero-Assumption Schema Enforcement**: Across both the deterministic analyzer (`lib/brief/analyze.ts`) and the structured parsing schema (`types/brief.ts`), unmentioned slots are emitted with `value: null` and `status: 'missing'`, rendering in `components/brief/brief-overview.tsx` as *"To be confirmed"* (`_To be confirmed_` in Markdown exports) rather than inventing defaults.
3. **Interactive Dual-Panel Studio & State Sync (`components/brief/brief-studio.tsx`, `store/useBriefStore.ts`)**:
   - `BriefStudio` (`app/page.tsx`) coordinates live deferred analysis (`useDeferredValue`), segmented text highlighting (`lib/brief/segments.ts`), bidirectional hover/click scroll-to-citation synchronization, deliverables checklist tracking, and Markdown/email export (`lib/brief/export.ts`).
   - `useBriefStore` (`store/useBriefStore.ts`) provides a Zustand store managing `rawText`, `items`, `vagueTerms`, `questions`, active tab, selection/hover span state, and race-safe `parseGeneration` handling backed by `sanitizeParsingResult`.
4. **Offline-First Deterministic Reliability (`lib/brief/analyze.ts`, `lib/mockParser.ts`)**: Client requests are analyzed deterministically with zero external network dependency for core parsing, while `app/api/parse/route.ts` initializes `GEMINI_API_KEY` from environment configuration for optional server-side LLM integration guarded by `parseUntrustedResult`.

---

## Mandatory Disclosures Table (Competition Integrity & Rules Compliance)

| Tool / Resource Category | Name / Model / Package | Purpose & Usage in Project | Pre-existing vs. Built in Window |
| :--- | :--- | :--- | :--- |
| **AI Foundation Model** | Google Gemini API (`GEMINI_API_KEY` in `app/api/parse/route.ts`) | Environment hook for server-side structured extraction alongside the deterministic local engine. | Provided via API |
| **Frontend Framework** | Next.js `16.4.6` (App Router) & React `^19` | Full-stack web application framework, page routing, and API route structure. | Open-Source Library |
| **Styling & UI Kit** | Tailwind CSS `^4.3.3`, `@base-ui/react` `^1.5.0`, `shadcn` `^4.11.0`, `lucide-react` `^1.16.0` | Slate dark-theme UI styling, accessible dialog/tabs/checkbox/tooltip primitives, and iconography. | Open-Source Library |
| **State & Utilities** | Zustand `^5.1.0`, `clsx`, `tailwind-merge`, `class-variance-authority` | Client workspace state store (`store/useBriefStore.ts`) and class composition utilities. | Open-Source Library |
| **Analytics & Tooling** | `@vercel/analytics` `1.6.1`, TypeScript `5.7.3`, `pnpm` `12.3.4` | Web analytics integration, static type checking, and dependency/build management. | Open-Source Library |
| **Development Assistance** | AI Coding Assistant (Cursor / Antigravity) | Code generation, refactoring, UI prototyping, and technical documentation. | AI Build Assistant |

---

## Setup & Local Execution Guide

### Prerequisites

- **Node.js** 18.x or higher (20.x+ recommended for Next.js 16)
- **pnpm** (`pnpm@12.3.4` declared in `package.json`; `npm` or `yarn` can also be used)

### Installation Steps

1. Navigate to the project root:
   ```bash
   cd BriefReady
   ```
2. Install dependencies:
   ```bash
   pnpm install
   ```
3. Configure environment variables (optional for offline deterministic mode; required for Gemini API integration):
   Create a `.env.local` file in the root directory:
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   ```
4. Start the development server:
   ```bash
   pnpm dev
   ```
5. Open [http://localhost:3000](http://localhost:3000) in your browser.

### Production Build

```bash
pnpm build
pnpm start
```

---

## Testing & Reliability Validation

- **Type Checking & Build Verification:** Run `pnpm build` (via Next.js `16.4.6` and TypeScript `5.7.3`) to verify static types and production bundling across all components, stores, and parsing engines.
- **Runtime Citation Integrity Checks:**
  - `lib/spanValidator.ts` exposes `validateSpan`, `findExactOrClosestSpan`, `sanitizeParsingResult`, and `parseUntrustedResult` to verify every citation against `rawText.slice(start, end) === quote`.
  - `lib/mockParser.ts` runs `assertVerified` on parsed results, throwing immediately if any `confirmed`/`unclear` item lacks an exact source slice or if any vague term span drifts from `rawText`.
- **Built-In Interactive Samples:**
  - The studio header (`components/brief/app-header.tsx`) includes two one-click client request presets from `lib/brief/samples.ts`: **Try Bakery Sample** (*Crumb & Co.*) and **Try E-commerce Sample** (*Northwind Supply*), plus **Clear Workspace** for custom intake testing without an API key.
  - `lib/mockParser.ts` also includes offline sample definitions (`bakery` and `laundry`) for the standalone `useBriefStore` / `briefEngine` pipeline.

---

## Team Contribution Statement

- **Lead Developer & Architect:** 100% solo development covering problem definition, deterministic parsing and lexicon rules, span verification safeguards, Zustand state architecture, dual-panel studio UI, export formatters, and documentation completed during the official competition build window.
