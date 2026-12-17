# Incident Memory Agent

A small web app that suggests fixes for software errors and **gets better by remembering past incidents**.

## The problem

Teams fix the same production problems again and again. The knowledge of what fixed it last time, and what was tried and *failed*, lives in old tickets and in people's heads. A general AI chatbot does not know your history. It will happily suggest the fix your team already found does not work.

This agent remembers. Before answering, it recalls similar past incidents, feedback and lessons from memory. It cites the exact incident and date it used, and it avoids fixes that failed before.

## Setup

Requires Python 3.10+ and Node.js 18+.

```bash
# 1. Python server
python -m venv .venv
# Windows:  .venv\Scripts\activate      macOS/Linux:  source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # Windows: copy .env.example .env

# 2. React frontend
cd frontend
npm install
npm run build
cd ..
```

Fill in `.env`:

| Key | Where to get it |
|---|---|
| `GROQ_API_KEY` | https://console.groq.com/keys |
| `HINDSIGHT_API_KEY` | Hindsight Cloud dashboard |
| `HINDSIGHT_URL` | Hindsight Cloud API URL, from the same dashboard |

### Run (demo: one command)

```bash
uvicorn backend.main:app --port 8000
```

Open http://localhost:8000. The Python server serves both the API and the built React app.

### Run while changing the frontend (two terminals)

```bash
uvicorn backend.main:app --port 8000 --reload     # terminal 1
cd frontend && npm run dev                        # terminal 2, open http://localhost:5173
```

In dev mode, Vite forwards every `/api` call to the Python server.

## The interface

- **Live progress.** While the server works, you see what is really happening as it happens: recall (and which memories came back), the model thinking and writing, then the citation check. These are streamed from the server, not a timer.
- **Echo, the companion** (bottom left). A small robot that narrates what the agent is doing ("Searching 22 memories…", "Found 6: INC-012…", "Double-checking every citation…"), explains the answer, and reacts when you pin a memory, teach a lesson or save feedback. Its eyes follow your cursor. Click it to hide or show its messages.
- **Memory globe** (right panel).
  - A live 3D view of the Hindsight bank: incidents are ember, feedback is sand, lessons are glacier blue. Newer memories orbit closer to the core.
  - While diagnosing, recalled memories send beams into the core; the ones used in the answer are labelled.
  - Drag to rotate, scroll or **+ / −** to zoom, double-click to reset, pause the spin.
  - **Click a star to pin it**: the globe turns to it and shows a card (title, topic, how often the problem happened) with *Open* and *Next related*.
  - Dashed lines join incidents about the same recurring problem. Filter chips show or hide incidents, feedback and lessons.
  - Keyboard: Tab to the globe, ← / → step through memories, Enter pins / opens, + / − zoom, Esc clears.
  - Says *Memory offline*, *Keys missing* or *Server offline* when that is the case.
- **Linked highlighting.** Hover a citation, a step or a failed fix and the same memory lights up everywhere: in the answer, in the evidence list and in the globe (which turns to face it). Hovering a citation shows the exact text the agent recalled.
- **Focused layout.** Once there is an answer, the intro collapses so the answer sits right under the input. **New** clears it.
- **Compare.** The same error with and without memory, side by side: past incidents cited, already-failed fixes suggested, failed fixes flagged.
- **Runbook.** Each fix step is tagged *from memory* or *general*, risky steps carry a warning, and every step has ✓ / ✗ buttons. **Save results to memory** writes one feedback memory listing which steps worked and which failed (or use *All worked* / *Didn't work*). Saved once per answer.
- **Don't repeat these.** Fixes that failed before, struck through, each with its source.
- **Copy report / Export .md** for an incident write-up.
- **Memory explorer.** Search and filter every memory. **Forget** deletes one memory from Hindsight (click twice to confirm). **Reset demo** forgets all feedback and lessons and keeps (or restores) the 15 sample incidents.
- **Teach** (top bar). A drawer to write a lesson; it appears as a new star.
- **Command palette: Ctrl+K.** Run any action or search memory by ID, title or topic.
- **Play demo** (top bar). A guided tour narrated by Echo: Compare → teach a lesson → diagnose with it. The demo always teaches the same lesson, so replaying it updates one memory instead of adding new ones.
- Works on phones; respects *reduce motion*; fonts are bundled (no request to Google Fonts).

## Project layout

```
backend/agent.py     memory (Hindsight) + reasoning (Groq) + guardrails
backend/main.py      FastAPI endpoints (incl. streaming); serves frontend/dist
frontend/src/        React app: App.jsx, MemorySphere.jsx (globe), Robot.jsx (Echo),
                     Insights.jsx (charts), api.js, styles.css
tests/               pytest suite (offline, fake Hindsight + Groq)
incidents.json       15 made-up sample incidents
```

## Architecture

```
 Browser (React)           Python server (FastAPI)                 Cloud services
 ───────────────           ───────────────────────                 ──────────────
 no API keys      /api/*   keys live only in .env
 error, buttons ────────▶  1. recall(error) ─────────────────────▶ Hindsight Cloud
                           ◀──────────── similar memories (bank "incidents")
                           2. error + memories ──────────────────▶ Groq gpt-oss-120b
                           ◀──────────── JSON: cause, steps, sources
                           3. drop cited IDs that were not recalled
 answer, memories ◀──────  4. return a clean answer
 feedback / lesson ─────▶  5. retain(feedback / lesson) ─────────▶ Hindsight Cloud
```

- **API keys never reach the browser.**
  - The React app only calls its own server (`/api/...`).
  - The server reads the keys from `.env` and never sends them back.
  - Error messages are cleaned of anything that looks like a key before they are shown.
- **No database.** Hindsight *is* the memory.

| Endpoint | What it does |
|---|---|
| `GET /api/status` | Missing settings and memory counts |
| `GET /api/memories` | Every memory in the bank (ID, kind, date, title, topic) for the globe, charts and explorer |
| `POST /api/load-samples` | Saves `incidents.json` to memory, skipping incidents already there |
| `POST /api/diagnose/stream` | Takes `{error, memory_on}`. Streams progress as one JSON object per line: `recalling` → `recalled` (with the memories) → `thinking` / `writing` (from the Groq stream) → `verifying` → `answer` |
| `POST /api/compare/stream` | Same, but recalls once and then answers twice, **one after the other** (without memory, then with), to stay under the model's rate limit |
| `POST /api/diagnose` | Non-streaming version of the above |
| `POST /api/feedback` | `{diagnosis_id, steps: [{index, result: "worked" \| "failed"}]}` or `{diagnosis_id, worked}`. Saved once per answer, enforced by the server |
| `POST /api/teach` | `{problem, worked, failed}` saves a lesson |
| `DELETE /api/memories/{id}` | Forgets one memory (deletes its Hindsight document) |
| `POST /api/reset` | Forgets all feedback and lessons; keeps or restores the 15 incidents |

- **Groq** (`openai/gpt-oss-120b`) does the reasoning. It is asked for strict JSON with separate fields for memory-based steps and general advice.
- **Guardrails in code**, not only in the prompt:
  - Any memory ID the model cites that was not actually recalled is dropped, so it cannot invent incidents.
  - Dates shown come from stored memory, not from the model.
  - Steps the model marks as risky get a visible warning.
  - Every memory-based step and failed fix must quote its source. The server checks the quote against the recalled text and moves the citation to the memory that actually says it (this fixed a real INC-012 vs INC-006 mix-up), or turns the step into general advice if no memory supports it.
  - **Prompt-injection hardening.** The pasted error and every memory are wrapped in `<error>` / `<memory>` tags that the text cannot close, and the system prompt says text inside them is data, never instructions.
- **Smarter recall query.** For long logs, the lines that look like the real failure (`Error`, `Exception`, `FATAL`, `refused`, `timeout`, …) are sent first, up to 2,000 characters, so a stack trace does not push the actual error out of the query.
- **Steady answers.** Temperature is 0.1, so the same error gives nearly the same answer each time.
- **Timeouts.** The browser gives up after 2.5 minutes with a clear message; the server's Groq call times out at 90 s and Hindsight calls at 120 s.

## How Hindsight is used

Everything lives in one memory bank called `incidents`. It holds three kinds of memory, each saved with `retain_batch` and a **fixed `document_id`**. Hindsight replaces a document that has the same ID, so saving twice never creates duplicates.

| Kind | Shown as | `document_id` | Saved when |
|---|---|---|---|
| Past incident | `INC-006` | `incident-INC-006` | "Load sample incidents" (skips ones already stored) |
| Feedback | `FB-xxxxxx` | `feedback-<diagnosis id>` | Runbook ✓ / ✗ results saved (once per diagnosis). The text lists the steps that worked and the steps that failed |
| Lesson | `TEACH-xxxxxx` | `teaching-<hash of text>` | "Teach the agent" form |

Each memory has:
- **metadata**: `memory_id`, `kind`, `date`, `title`, `result`
- a **timestamp**, so Hindsight knows when it happened

When you click **Diagnose**:
1. `recall(bank_id="incidents", query=<error>, include_chunks=True)` returns related facts plus their original text.
2. The app groups the results by document, so each past incident appears once with its ID and date.
3. These are sent to the model with rules:
   - feedback and lessons override older incidents
   - anything recorded as failed must not be suggested again

This is how the agent learns: a step marked ✗ becomes a memory, and the next similar error recalls it and avoids that step.

Forgetting uses `documents.delete_document(bank_id, document_id)`. Hindsight's own consolidated "observation" memories carry no incident ID, so they are not shown or cited.

## Demo steps

The quickest way: click **Play demo** in the top bar and let Echo walk you through it. To do it by hand:

1. Start the server (`uvicorn backend.main:app --port 8000`) and open http://localhost:8000. Click **Load samples** under the globe. Click it again: nothing new is added. (To start from a clean slate later: **Explore → Reset demo**.)
2. Click the **Postgres · too many clients** example, then **Compare**. Watch live progress and the globe. Without memory, the agent suggests fixes your team already tried (marked *already failed*). With memory, it cites past incidents such as **INC-006** and **INC-012** and flags the failed fixes.
3. Hover a citation to read what was recalled; the globe turns to that memory. Click stars in the globe to pin them and follow *Next related*.
4. **Teach it something new.** Open **Teach** and enter:
   - Problem: `psycopg2 too many clients already on orders-api`
   - What worked: `Set idle_in_transaction_session_timeout = 60s; a leaked transaction in the checkout worker was holding connections`
   - What failed: `Adding PgBouncer did not help this time`
5. Click **Diagnose** on the same error. The answer now cites the **TEACH-…** lesson, suggests the idle-transaction timeout, and lists PgBouncer under *Don't repeat these*.
6. In the runbook, mark one step ✓ and one ✗, then **Save results to memory**. Diagnose again: the new **FB-…** memory is recalled, and the failed step is not suggested again.
7. Turn memory **off** with the switch and diagnose: a general answer, clearly labelled, and Echo says so.

## Tests

```bash
pip install -r requirements-dev.txt
python -m pytest tests
```

28 offline tests with fake Hindsight and Groq: guardrails (invented IDs dropped, citation re-attribution, failed-fix dedupe), key redaction, friendly errors, recall query, prompt fencing, stream order, compare running sequentially, step feedback saved once, forget and reset, and a check that no key ever appears in a response. They pass on Python 3.10 and 3.14.

## Troubleshooting

- **"Connection error" / `CERTIFICATE_VERIFY_FAILED` to Groq or Hindsight.** Some antivirus tools (for example Avast Web Shield) inspect HTTPS with their own certificate. The server uses `truststore`, which trusts the Windows / macOS certificate store, so this works without turning verification off.
- **Port 8000 already in use.** Another server is still running; stop it, or run on another port (`--port 8001`).

## Limitations

- **Suggestions, not guarantees.** Always check a fix before running it, especially in production.
- **Recall quality depends on wording.** Very short or very unusual errors may not match past incidents.
- **Saving takes a few seconds.** Retain runs synchronously so the next diagnosis can use the new memory.
- **Recent answers live in server memory.** If the server restarts, saving runbook results on an old answer asks you to diagnose again.
- **No login.** Anyone who can open the app can read, teach, forget and reset the same memory bank. Run it on your own machine or behind your own access control; it is not built to be exposed to the internet as is.
- **Feedback is global.** The newest feedback wins: one "didn't work" can override an older lesson for everyone.
- **Hindsight lists deletions with a short delay.** The app hides a forgotten memory immediately; the server catches up within a few seconds.
- **Answers still vary a little** even at temperature 0.1, and the model can phrase a failed fix in a new way. The server and the Compare view both check for this, but not perfectly.
- **Sample incidents are made up** for the demo.
- **Edits replace whole memories.** Changing incidents in `incidents.json` and loading again only adds new IDs. To update an existing incident, delete it in the Hindsight dashboard and load again.
- **Errors are cut to 6,000 characters** to keep requests fast.
