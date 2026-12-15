# TechSpire AI Sales Hunter

**Specification Alignment:** TechSpire AI Sales Hunter – 7-Week Development Tracker, Version 1.0

TechSpire AI Sales Hunter is an AI-assisted B2B lead discovery, website research, lead scoring, personalised sales pitch generation, and manual CRM management platform built with **Next.js App Router (TypeScript)**, **Tailwind CSS v4**, **Supabase Auth & PostgreSQL (with Row Level Security)**, **OpenStreetMap / Overpass API**, **Cheerio**, and **Google Gemini (`@google/genai`)**.

The founder reviews, edits, approves, copies, and manually contacts prospects—there is no automated messaging or bulk sending.

---

## 1. Architecture Overview

- **Frontend & Backend:** Next.js App Router (`src/app/`) with server-side Route Handlers (`src/app/api/**/route.ts`) and React Client/Server components.
- **Database & Auth:** Supabase Auth + Supabase PostgreSQL (`@supabase/ssr`, `@supabase/supabase-js`) with multi-tenant `organisations` and `profiles` isolation enforced by Row Level Security (`public.current_user_organisation_id()`).
- **Discovery Providers:** Pluggable `DiscoveryProvider` abstraction defaulting to **OpenStreetMap / Overpass API** + **Nominatim** geocoding (`OverpassProvider.ts`) and a validated **CSV Upload Fallback** (`CsvImportProvider.ts`) with interactive column mapping.
- **Website Research:** SSRF-hardened, `robots.txt`-aware Cheerio crawler (`WebsiteResearchService.ts`) checking homepage and permitted pages (`/about`, `/contact`, `/services`, `/booking`).
- **AI Intelligence & Pitch Studio:** Server-side Gemini integration (`GeminiAnalysisService.ts`, `PitchGenerationService.ts`) via `@google/genai` (`gemini-4-hydrogen`) enforcing structured JSON schemas, prompt-injection isolation, multi-style pitch generation (`short`, `professional`, `friendly`), and revision versioning.

---

## 2. Database Schema & Row Level Security (Supabase)

Apply the full SQL migration located at `supabase/migrations/001_initial_schema.sql` inside your Supabase SQL Editor or via Supabase CLI:

- **Tenancy:** `organisations`, `profiles` (auto-bootstrapped on user signup via `handle_new_user()` trigger)
- **Lead Pipeline:** `campaigns`, `leads`, `lead_sources`, `website_audits`, `ai_analyses`, `discovery_jobs`, `duplicate_decisions`
- **AI Sales Pitches:** `sales_pitches`, `sales_pitch_versions`
- **CRM:** `activities`, `followups`, `deals`, `proposals`, `audit_logs`

Every table enforces `ENABLE ROW LEVEL SECURITY` scoped strictly to `organisation_id = public.current_user_organisation_id()`—no permissive `USING (true)` policies exist.

---

## 3. Environment Variables

Copy `.env.example` to `.env.local` (or configure in Vercel Project Settings):

```bash
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
NEXT_PUBLIC_APP_URL=http://localhost:3000
SUPABASE_SERVICE_ROLE_KEY=
GEMINI_API_KEY=
OVERPASS_API_URL=https://overpass-api.de/api/interpreter
NOMINATIM_USER_AGENT=TechSpireAISalesHunter/1.0
```

Never expose `SUPABASE_SERVICE_ROLE_KEY` or `GEMINI_API_KEY` in `NEXT_PUBLIC_*` variables.

---

## 4. Core Workflow

`CREATE CAMPAIGN -> DISCOVER BUSINESSES -> SAVE & DEDUPLICATE -> WEBSITE RESEARCH -> GEMINI AI ANALYSIS -> LEAD SCORING -> AI SALES PITCHES (SHORT / PROFESSIONAL / FRIENDLY) -> FOUNDER REVIEW, EDIT & COPY -> MANUAL CONTACT & CRM`

1. **Campaigns (`/campaigns/new`, `/campaigns`, `/campaigns/[id]`):** Create, edit, pause/resume, archive, and monitor campaigns with target location, category, keywords, TechSpire services, and `max_records`.
2. **Discovery (`/find-leads`):** Query OpenStreetMap via Overpass (with keyword prioritization) or upload/paste a CSV with interactive column mapping and row-level validation.
3. **Deduplication (`/leads/all`):** Matches normalized domains, exact source identifiers, and normalized business name + address. Shared phone numbers alone **never** trigger auto-merging. Every merge can be audited and undone.
4. **Website Audit (`/website-audit`):** Inspects reachable public pages with DNS/IP SSRF blocking, `robots.txt` respect, and extracts phones, emails, contact forms, SSL status, and booking flows with source URLs.
5. **AI Research & Scoring (`/ai-research`, `/lead-scoring`):** Produces evidence-cited observations, explicit `unknowns`, and a transparent 5-factor 0–100 priority score (`20 + 25 + 25 + 15 + 15`).
6. **Sales Pitches (`/sales-pitches`):** Generates Short, Professional, and Friendly sales pitches from verified lead evidence. Founders review, edit, save version history, approve, and copy text to clipboard locally for manual sending.
7. **CRM, Follow-ups & Deals (`/crm`, `/interested-leads`, `/followups`, `/deals`):** Full 12-stage manual sales pipeline (`New` through `Won` / `Lost`), manual interaction logging, reminders, and proposals.

---

## 5. Local Development & Testing

```bash
npm install
npm run lint    # TypeScript typecheck (tsc --noEmit)
npm test        # Unit tests (tests/core.test.ts)
npm run build   # Production Next.js build
npm run dev     # Starts Next.js on http://0.0.0.0:3000
```

---

## 6. Deployment (Vercel)

1. Push repository to GitHub and import into Vercel (Next.js framework preset).
2. Add all required environment variables in Vercel Project Settings.
3. Run `supabase/migrations/001_initial_schema.sql` in your Supabase project.
4. Configure Supabase Auth Redirect URLs (`https://<your-domain>/auth/callback` and `/reset-password`).
