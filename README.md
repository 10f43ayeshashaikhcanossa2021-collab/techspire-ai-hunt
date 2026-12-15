# TechSpire AI Sales Hunter

**Specification Alignment:** TechSpire AI Sales Hunter – 7-Week Development Tracker, Version 1.0

TechSpire AI Sales Hunter is an AI-assisted B2B lead discovery, website research, lead scoring, personalised sales pitch generation, and manual CRM management platform built with **Next.js App Router (TypeScript)**, **Tailwind CSS v4**, **Firebase Authentication & Cloud Firestore**, **OpenStreetMap / Overpass API**, **Cheerio**, and **Google Gemini (`@google/genai`)**.

The founder reviews, edits, approves, copies, and manually contacts prospects—there is no automated messaging or bulk sending.

---

## 1. Architecture Overview

- **Frontend & Backend:** Next.js App Router (`src/app/`) with server-side Route Handlers (`src/app/api/**/route.ts`), Firebase Web SDK real-time listeners (`onSnapshot`), and verified Firebase ID token Bearer authorization.
- **Database & Auth:** Firebase Authentication (Email/Password + Email Verification + Google Sign-In) and Cloud Firestore (`firebase`, `firebase-admin` token verification + Cloud Firestore REST v1 client) with multi-tenant `organisations`, `memberships`, and `profiles` isolation enforced by Firestore Security Rules (`firestore.rules`).
- **Discovery Providers:** Pluggable `DiscoveryProvider` abstraction defaulting to **OpenStreetMap / Overpass API** + **Nominatim** geocoding (`OverpassProvider.ts`) and a validated **CSV Upload Fallback** (`CsvImportProvider.ts`) with interactive column mapping.
- **Website Research:** SSRF-hardened, `robots.txt`-aware Cheerio crawler (`WebsiteResearchService.ts`) checking homepage and permitted pages (`/about`, `/contact`, `/services`, `/booking`).
- **AI Intelligence & Pitch Studio:** Server-side Gemini integration (`GeminiAnalysisService.ts`, `PitchGenerationService.ts`) via `@google/genai` enforcing structured JSON schemas, prompt-injection isolation, multi-style pitch generation (`short`, `professional`, `friendly`), and revision versioning.

---

## 2. Cloud Firestore Collections & Security Rules

Firestore Security Rules are defined in `firestore.rules` (validated against `eslint.config.js` and `tests/firestore.rules.test.ts`), covering 17 multi-tenant collections:

- **Identity & Tenancy:** `users`, `profiles`, `organisations`, `memberships`
- **Lead Pipeline & Discovery:** `campaigns`, `businesses`, `leads`, `research_jobs`, `research_evidence`, `ai_reports`, `duplicate_decisions`
- **AI Sales Pitches:** `pitch_drafts`, `message_drafts`
- **CRM & Pipeline:** `activities`, `follow_ups`, `deals`, `proposals`

Every tenant-owned collection enforces verified authentication (`request.auth.token.email_verified == true`), strict `organisation_id` ownership/membership verification, immutable identity fields (`id`, `organisation_id`, `created_at`), and server-checked validation.

---

## 3. Firebase Configuration & Environment Variables

Client configuration defaults to `firebase-applet-config.json` (using its provisioned `firestoreDatabaseId`) and can be overridden via `.env.local` or hosting environment variables:

```bash
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_DATABASE_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_APP_URL=http://localhost:3000

GEMINI_API_KEY=
OVERPASS_API_URL=https://overpass-api.de/api/interpreter
NOMINATIM_USER_AGENT=TechSpireAISalesHunter/1.0
```

Never expose `GEMINI_API_KEY` in `NEXT_PUBLIC_*` variables.

### Firebase Console Checklist
1. Enable **Email/Password** and **Google** sign-in providers under **Firebase Console -> Authentication -> Sign-in method**.
2. Add your local (`localhost`) and production hosting domains under **Authentication -> Settings -> Authorized domains** for Google Sign-In popups.
3. Review and deploy `firestore.rules` to your Firestore database before sharing with external users.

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
npm test        # Unit & security rules invariant tests (tests/*.test.ts)
npm run build   # Production Next.js build
npm run dev     # Starts Next.js on http://0.0.0.0:3000
```
