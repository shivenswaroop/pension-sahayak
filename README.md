# पेंशन सहायक (Pension Sahayak)
**An AI-assisted Hindi workflow for UP old-age pension applications, built for the field worker.**
हिंदी में बना टूल जो लेखपाल / पंचायत सहायक को वृद्धावस्था पेंशन आवेदन जाँचने में मदद करता है।

Kenpath "Full Stack AI Engineer" assignment. Node.js server, vanilla JS front end, Postgres storage, Groq LLM, all synthetic data.

## 1. The problem and who it affects
Uttar Pradesh pays a monthly old-age pension to people aged 60+ from poor households (Social Welfare Department, SSPY portal). Citizens apply online or at a Jan Seva Kendra. A field worker then checks documents, eligibility and visits the home. Today that means a long unsorted list, repeated manual document checks, scanned documents with spelling and date mismatches, and slow returns when something is missing. The people who wait longest are the oldest, those living alone and those who cannot travel.

## 2. What the application does
Login, then an **overview** ordered by who to see first (age, days pending, living alone / cannot travel). Each application moves through four steps:

| Step | Worker does | Assistant helps with |
|---|---|---|
| 1. Document check | confirm 6 documents, or send back | compares OCR text of each document with the form: name spelling, date of birth, income, account holder |
| 2. Eligibility | confirm age, income, other pension | rules engine does the arithmetic; the LLM reads the applicant's own statement for facts the form misses (land, earning family members, another pension) |
| 3. Field visit | records what they saw, at the house | writes case-specific questions to ask; compares the worker's visit notes with the application and flags contradictions |
| 4. Final decision | **approve, reject or return** (reason required for reject/return, second click to confirm) | drafts the decision note in simple Hindi for the worker to edit |

Returned applications wait for the citizen. Every action is written to an append-only, hash-chained **audit history** (who, when, what, and what the assistant suggested).

## 3. Where AI helps, and why, and where it does not
- **LLM (Groq, `openai/gpt-oss-120b` by default)** is used where the input is messy text: OCR from scanned papers, a handwritten/dictated statement, visit notes. Rules cannot read these.
- **Rules engine (`lib/rules.js`)** owns all arithmetic and thresholds: age, income limits, missing documents, priority score. It is deterministic and testable.
- The model **cannot decide**. Output is forced into a fixed JSON shape and validated; unknown fields are dropped. The only way to change an application is a worker request to `/action`, which the server checks against a state machine.
- Applicant text is passed inside a `<data>` block with an instruction to treat it as untrusted. A test checks that a hostile model output cannot approve anything.
- **Truthful fallback:** if there is no key, the daily cap is reached, the model times out, or returns invalid output, the app shows rules-only results and labels them "केवल नियम (AI उपलब्ध नहीं: reason)". The fallback is logged and counted in the metrics page.
- Limits on cost: one explicit "सहायक से सुझाव लें" click per call (no background calls), 8K-token prompts, `LLM_DAILY_CAP` (default 300 calls/day).

## 4. How impact would be measured
The `/` "प्रभाव/मीट्रिक" page already shows live numbers from the database:
- median model latency, share of answers that fell back to rules only;
- **agreement rate** between worker decision and suggestion (too high may mean rubber stamping, too low means the suggestions are not useful);
- applications waiting over 30 days, decided vs total;
- audit chain verification.
In a real pilot I would compare, for one block over 8 weeks with and without the tool: days from application to decision, share returned for missing documents after step 1, time per application (from audit timestamps), and wrongly rejected cases found on appeal. Why it should work: it removes repeated checking, puts the oldest and most vulnerable first, and keeps the worker as the decision maker.

## 5. Architecture
```
Browser (Hindi UI, vanilla JS, no secrets)
   |  HTTPS, HttpOnly signed session cookie
Node server.js  -- auth, rate limits, state machine, validation, security headers
   |-- lib/rules.js   deterministic eligibility, priority, drafts (also the fallback)
   |-- lib/llm.js     Groq client: prompt, timeout, JSON validation, fallback, daily cap, event log
   |-- lib/store.js   Postgres (DATABASE_URL) or JSON file; optimistic locking; hash-chained audit
Groq API (key lives only in the server environment)       Postgres (Render free)
```
Main decisions:
- **Secrets server-side only.** `GROQ_API_KEY` and `SESSION_SECRET` are environment variables; never sent to the browser or committed (`.env` is git-ignored).
- **LLM as advisor, rules as authority, human as decider.** Three separate layers, so a model mistake cannot become a wrongly decided application.
- **Durable state in Postgres**, applications as JSONB with a version column (optimistic locking, concurrent edits get `version_conflict`). Audit rows are append-only and each stores `hash = sha256(previous hash + entry)`; `/api/audit/verify` recomputes the chain.
- **Vanilla JS, no build step,** large touch targets, labelled fields, keyboard focus, `lang="hi"`.
- **Rules are configuration** (`RULES_*` env vars), not code, so a district can change them.
- Honest limits: one demo login, no real authentication, no real documents (OCR text is synthetic), no Aadhaar numbers anywhere, Render free tier sleeps after 15 minutes (first load can take about a minute), and the free Postgres expires after 30 days.

## 6. Source of the rules, and their status
The thresholds are **configurable and not authoritative**. They come from public government pages and could be out of date, so the UI says so too. Verify against the current Social Welfare Department order before any real use.
- Age 60+, annual income up to Rs 46,080 (rural) and Rs 56,460 (urban), not benefiting from another pension, bank account needed, pension Rs 1000/month: UMANG scheme page https://web.umang.gov.in/landing/scheme/detail/uttar-pradesh-old-age-pension-scheme_upoaps.html
- Documents (bank passbook, passport photo, Aadhaar, tehsil income certificate, age proof, family register copy for rural) and the same income limits: Mau district page (scheme listed 01/04/2016 to 31/12/2030) https://mau.nic.in/scheme/%E0%A4%B0%E0%A4%BE%E0%A4%B7%E0%A5%8D%E0%A4%9F%E0%A5%8D%E0%A4%B0%E0%A5%80%E0%A4%AF-%E0%A4%B5%E0%A5%83%E0%A4%A6%E0%A5%8D%E0%A4%A7%E0%A4%BE%E0%A4%B5%E0%A4%B8%E0%A5%8D%E0%A4%A5%E0%A4%BE-%E0%A4%AA%E0%A5%87/
- Scheme overview and the active bank account requirement: SSPY FAQ https://sspy-up.gov.in/FAQ_OAP.aspx
- Etah district page (2018) shows older pension amounts (Rs 400 for ages 60-79), a sign these pages differ in age, which is why the pension amount is not used by the app: https://etah.nic.in/hi/scheme-category/%E0%A4%B0%E0%A4%BE%E0%A4%B6%E0%A5%8D%E0%A4%9F%E0%A5%8D%E0%A4%B0%E0%A5%80%E0%A4%AF-%E0%A4%AC%E0%A5%83%E0%A4%A6%E0%A5%8D%E0%A4%A7%E0%A4%BE%E0%A4%B5%E0%A4%B8%E0%A5%8D%E0%A4%A5%E0%A4%BE-%E0%A4%95%E0%A4%BF/
The exact verification steps and who performs them (lekhpal, panchayat sahayak, block level) differ by district. The four-step workflow is a simplified model of that process, not a copy of an official one.

## 7. Tests
`npm test` runs 13 tests with Node's built-in runner:
- API: auth (no cookie, forged cookie, wrong password), data not leaking OCR, step order, missing documents block pass, reasons required, override needs a reason, stale version rejected, closed applications immutable, audit chain and tamper detection, metrics, oversized body and path traversal.
- LLM layer against a mock OpenAI-compatible server: valid answer is tagged and logged; 503 and garbage output fall back to rules; hostile model output cannot add a decision or change state; the key never appears in the request body sent to the browser.
- Store contract on the file store and on Postgres (run in an in-process emulator, `pg-mem`; the real Postgres server path runs at deploy).
Not covered: browser automation in CI (UI was checked by hand in headless Chrome at 390px and 1280px), load tests, real Groq output quality (see the live log in the repo issues/notes).

## 8. Run locally
```
git clone <repo> && cd pension-sahayak
npm install
cp .env.example .env        # optional; export the variables or use your shell
GROQ_API_KEY=your_key node server.js     # without a key it runs rules-only
# open http://localhost:8000   login: karyakarta / Demo@1234
npm test
```
Set `DATABASE_URL` for Postgres; otherwise data is a local `.data/data.json`.

## 9. Deploy (Render free)
Use `render.yaml` (web service plus free Postgres). Set `GROQ_API_KEY` in the dashboard. `SESSION_SECRET` is generated.
