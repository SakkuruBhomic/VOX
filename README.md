# VOX — Bilingual Telugu / English Campus Voice Assistant

VOX is a full-stack Next.js speech-to-speech campus assistant for students, faculty, club leaders, canteen managers, and academic approval officials, powered by **Sarvam AI** (`saaras:v4` STT, `bulbul:v4-flash` TTS, and `sarvam-105b` NLU fallback) and real-time college portal attendance syncing.

## Key Capabilities

- **Voice Layer (Sarvam AI)**:
  - `saaras:v4` STT (`mode: "codemix"`, `language_code: "unknown"`) with campus keyterms — auto-detects Telugu (`te-IN`), English (`en-IN`), and Tenglish without manual language selection.
  - `bulbul:v4-flash` streaming MP3 TTS (~350–600ms) with `bulbul:v3` fallback; English numerals preserved inside Telugu replies.
  - Tap-to-Talk AND continuous **VAD Hands-Free mode** (Web Audio RMS speech/silence detection).
  - Responses automatically match the spoken language (defaulting to Telugu+English mixed if ambiguous).
- **Auth & Role Profiles**:
  - **Student Login**: Roll number only (no password), reusing the persistent WebPros portal session pattern from `attendance-tracker`.
  - **Staff / Official Login**: ID + password for Faculty (`FAC101`, `FAC102`), Club Leaders (`CLUB1`, `CLUB2`), Canteen Managers (`CANTEEN1`, `CANTEEN2`), and IAN Hierarchy Officials (`COORD_CSE`, `DHOD_CSE`, `HOD_CSE`, `DEAN1`).
- **Decoupled Campus & Hierarchy Services**:
  - `src/services/attendance/`: Live WebPros scraping, subject breakdown, safe-skip calculator, what-if simulator (tomorrow, leave/holiday aware, specific P1–P8 periods), End-of-Day projection, Daywise register queries, and proactive `<75%` alerts.
  - `src/services/timetable/`: Swappable `ITimetableProvider` interface backed by mock config JSON (`TODO` for live ERP integration) with `Mon–Sat` schedules for students and faculty.
  - `src/services/navigation/`: Multi-floor campus adjacency graph + Dijkstra shortest path + chained `next class -> directions`.
  - `src/services/canteen/`: Dual-canteen CRUD + cheapest-price voice comparison.
  - `src/services/clubs/`: Student club directory, locations, and club-leader voice announcement updates.
  - `src/services/hierarchy/`: IAN Institutional Academic Network workflow (`Student -> Class Coordinator -> Deputy HOD -> HOD -> Admin`) for leave/OD/event requests, AI formal letter generation, and voice approvals.
  - `config/colleges/*.json`: Multi-college config architecture (`viit.json`, `nsrit-demo.json`) with zero hardcoded college logic inside core services.

## Local Setup

```bash
npm install
cp .env.example .env.local   # Add WEBPROS_EMP_ID, WEBPROS_EMP_PASSWORD, SARVAM_API_KEY
npm run dev                  # Runs on http://localhost:3000
npm run test:services        # Runs full API + Sarvam voice round-trip checks
```

## Deploy to Vercel

Set `WEBPROS_EMP_ID`, `WEBPROS_EMP_PASSWORD`, `SARVAM_API_KEY`, `SESSION_SECRET`, and `NEXT_PUBLIC_COLLEGE_ID=viit` in Vercel environment variables (`bom1` Mumbai region configured in `vercel.json`).
