# MindPath — AI Wellness Coach & Burnout-Detection Platform

> A GenAI-powered web app that helps students preparing for high-stakes exams
> (NEET, JEE, GATE, CAT, UPSC, CUET) understand their emotions, detect burnout
> **early**, and get personalized support — an empathetic, always-available digital companion.

![Tech](https://img.shields.io/badge/stack-HTML%20%C2%B7%20CSS%20%C2%B7%20Vanilla%20JS-7b6ef6)
![Deps](https://img.shields.io/badge/dependencies-zero-37c293)
![AI](https://img.shields.io/badge/AI-offline%20engine%20%2B%20optional%20Gemini-3ec9c0)
![Privacy](https://img.shields.io/badge/data-100%25%20local-3ec9c0)

## Challenge Vertical
**Mental Wellness Tracker** — PromptWars by Google for Developers

## Chosen Persona
Students preparing for **GATE, JEE, NEET, CAT, UPSC, CUET** — high-pressure aspirants
who experience exam anxiety, burnout, self-doubt, sleep disruption and social pressure.

---

## Run it locally
It's a **single, self-contained HTML file** — no build, no server, no install:

1. Download `mindpath-wellness-tracker.html`
2. Double-click it (Chrome, Edge, Firefox or Safari)

A soothing landing page → onboarding flow collects your exam, goal, study hours, sleep
and stress level, computes a **Wellness Baseline Score** + personalized plan, then seeds a
week of demo data so every chart and AI insight is populated. *("Explore the demo" skips onboarding.)*

## Deploy it (Vercel / any static host)
This is a static site — **zero configuration**:

- **Vercel**: import the GitHub repo at [vercel.com/new](https://vercel.com/new) → Framework Preset
  **Other** → Deploy. The included `index.html` redirects `/` to the app, so the root URL works.
  (Or, with the Vercel CLI: `npm i -g vercel` then run `vercel` in the project folder.)
- **GitHub Pages**: Settings → Pages → deploy from `main` / root.
- **Netlify / Cloudflare Pages / any host**: just drop the folder in.

---

## Product Vision
Not *just* a mood tracker — an **AI Wellness Coach + Early Burnout-Detection platform**
that understands student emotions, detects stress/burnout/low-motivation early, delivers
personalized interventions, tracks progress over time, and escalates risk when necessary.

## Feature Map

### 1 · Conversational AI Coach
- A genuinely helpful, **intent-aware** companion: it recognises focus problems, a bad mock
  score, sleeplessness, low motivation, family pressure, comparison spirals, panic, and more —
  and replies with empathy + ONE concrete technique + a follow-up question, varied each turn
  and **personalised with your live data** (sleep, burnout risk, exam countdown).
- **Optional live Gemini** for an even smarter agent: **multi-turn memory (last 4 messages)**,
  **dynamic mood detection**, and a **proactive "suggestion"** field. Connect it inline on the
  Coach page or in Settings. **Graceful fallback** to the offline engine if there's no key or
  the API errors — the app never breaks.
- **Voice input** (🎙️ Web Speech API) on coach, journal & check-in; **conversation badge**.

### 2 · AI Mood Journal
- Open-ended entry with AI prompts, stress-tag chips, word count and a distraction-free
  **Therapy Mode**. Each entry returns a **percentage emotion breakdown** (Anxiety / Stress /
  Self-doubt / Burnout / Sadness / Motivation / Calm), sentiment, triggers and a coping insight.

### 3 · Burnout Prediction Engine
- Sleep + study hours + mood + energy + exercise → **burnout risk %** graded **Low / Medium /
  High / Critical**, shown as a live gauge with guidance.

### 4 · Daily Wellness Score
- Composite 0–100 from mood, sleep, study balance, activity and calm, with a per-component ring.

### 5 · Analytics & Insights
- **Emotional Trend** chart (Happiness / Anxiety / Confidence / Focus), **🔮 Exam-Stress
  Predictor**, **burnout trend**, **⚖️ Study-Life Balance** tracker, interactive **mood timeline**,
  and an **Algorithmic Meta-Insight** generated every 5 interactions.

### 6 · Adaptive Mindfulness
- Recommendation adapts to your mood/burnout. **Animated box breathing**, **5-4-3-2-1 grounding**,
  a 6-exercise library, and a camera **fatigue/eye-rest (20-20-20)** scan.

### 7 · Engagement & Gamification
- **Streaks**, an **XP system**, ranks (**Bronze → Silver → Gold → Platinum → Diamond Mind**),
  badges, a 30-day heat map, and **time-aware check-in prompts** (morning / afternoon / evening).

### 8 · Safety Layer (Crisis Detection)
- Distress phrases trigger an immediate caring response + **helpline escalation**. Always-visible
  **iCall India (9152987821)** banner plus a full **Resources** page (iCall, AASRA, Vandrevala,
  Tele-MANAS 14416, emergency 112, and 988 for the US).

### 9 · Privacy & Roles
- **Parent / Guardian view** hides journals & chat, exposing only wellness score, burnout risk
  and trends. All data lives in the browser's `localStorage`; export or wipe it anytime.

---

## Live AI (Gemini) — how it works & the honest security note
- **Default = offline engine.** MindPath ships with a rich, rule-based AI so it's fully
  functional with **zero setup or keys**. Great for the demo and for privacy.
- **Per-user key (recommended).** A student can paste their own free
  [Google AI Studio key](https://aistudio.google.com/apikey) on the Coach page or in Settings.
  It's stored only in their browser and powers the coach, daily tip and journal analysis.
- **One key for everyone (optional).** There is a `DEFAULT_GEMINI_KEY` constant near the top of
  the script. Paste a key there to give every visitor the live AI with no setup.
  > ⚠️ **Do not commit a real key to a public repo.** Google's secret-scanner will detect it,
  > auto-revoke it, and bots will burn your quota within hours. For a public deployment, use a
  > tiny **serverless proxy** (e.g. a Vercel Function) that holds the key as an environment
  > variable and forwards requests — never expose keys in client-side code. The app works fully
  > without any key, so the safe default is to leave it blank.

The Gemini call is structured-JSON (`{ reply, mood, suggestion }`) and is fed a compact, live
**student snapshot** (exam, mood, sleep, study hours, burnout risk, triggers, streak,
exam-countdown) so its advice is genuinely personalized — i.e. logical decisions from user context.

---

## How it maps to the review criteria

| Criterion | How MindPath addresses it |
| --- | --- |
| **Code Quality** — structure, readability, maintainability | One self-contained file, organized into clearly commented modules (`Helpers · Store · AI engine · Charts · Pages · Onboarding · UI · Voice/Camera · Events`). CSS **design tokens**, semantic HTML, consistent naming, small pure functions (`computeBurnout`, `computeWellness`, `AI_*`). The AI layer is abstracted so the offline engine and live Gemini share one interface. |
| **Security** — safe & responsible | A strict **Content-Security-Policy** (blocks all external scripts/objects/frames; only the optional Gemini call to Google is allowed) plus `referrer: no-referrer`. **All user input is HTML-escaped** before rendering (no `innerHTML` of raw input, no `eval`). **Crisis detection runs client-side regardless of AI backend.** API keys stay in `localStorage`; the README warns against committing secrets and recommends a serverless proxy for production. |
| **Efficiency** — optimal resources | One HTML file, **zero runtime dependencies**; charts drawn on `<canvas>` (no chart library, no framework); device-pixel-ratio-aware rendering; debounced resize re-render; progressive AI enhancement (instant offline result, then optional live upgrade). |
| **Testing** — validation of functionality | A zero-dependency headless harness (`smoke-test.js`, run via **`npm test`**) executes the real app under a DOM/Canvas stub, **boots it and renders all nine pages**, and drives the key flows (check-in, journal analysis, onboarding, theme/parent toggles, inline Gemini connect with offline fallback, coach reply, crisis path). It **exits non-zero on any error**, so it can gate CI. Every UI control also has toast feedback, empty states, input validation, and graceful `localStorage`/network failure handling. |
| **Accessibility** — inclusive & usable | **Skip-to-content** link, ARIA roles/labels, `aria-live` regions, full keyboard navigation, visible focus rings, `prefers-reduced-motion` support, 44px touch targets, labelled form controls, semantic landmarks, and a soothing, high-contrast **light theme** (dark mode available). |

### Run the tests
```bash
npm test          # or:  node smoke-test.js
```

---

## Assumptions Made
- Single-user prototype; no backend/auth for the demo.
- Without a Gemini key, AI responses are generated by the on-device engine.
- The student is preparing for Indian competitive entrance exams.
- All data is local (`localStorage`); nothing is uploaded except optional, direct Gemini calls.
- Mobile-responsive, accessible design throughout.

## File Structure
```
.
├── mindpath-wellness-tracker.html   ← the entire app (HTML + CSS + JS, single file)
├── index.html                       ← redirect so "/" works on Vercel & static hosts
├── smoke-test.js                    ← zero-dependency headless test harness (npm test)
├── package.json                     ← `npm test` / `npm start` scripts
├── .gitignore
└── README.md
```

---

_Built for PromptWars — Mental Wellness Tracker by Google for Developers._
