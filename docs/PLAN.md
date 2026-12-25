# ReproLab plan

ReproLab turns a plain-English bug report into a verified, failing Playwright
test. This file holds the stage list and the Stage 0 design. The working rules
are in [CLAUDE.md](../CLAUDE.md).

Status: **all six stages are built and committed. Three things are still
open, and all three need the owner: deploying it, running it with a real AI
model, and measuring it.** See Part H at the end of this file.

---

## Part A - Stages

Only one stage is built at a time. Each stage ends with a stop for approval.

| Stage | Goal | Done when |
|---|---|---|
| 0 - Plan | Architecture, folders, schemas, routes, risks, setup checklist. No code. | The owner approves this file. |
| 1 - Deployment proof | A deployed button triggers GitHub Actions, which opens a simple page with Playwright and returns a screenshot. No AI. | It works on the live URL. |
| 2 - Demo shop | Working shop, planted bugs and tests. | Tests prove every bug works with its flag ON and OFF. |
| 3 - Verifier | Test template and verification, using handwritten steps. | It accepts correct tests and rejects wrong or flaky ones. |
| 4 - Agent | LangGraph loop, limits, retries and saved traces. | It reproduces bug 1 from start to finish. |
| 5 - Product | Live timeline, history, video, rate limits and all bugs. | A visitor can complete the full flow on the live URL. |
| 6 - Proof and polish | Benchmark script, CI, recorded runs, README, architecture diagram, demo script. | Real numbers are reported, including failures. |

---

## Part B - Stage 0 design

### 1. What was checked, and when

Checked on **2026-12-24**. "Verified" means read from the official page or the
npm registry on that date. "Unverified" means it still needs a check before we
depend on it.

**Package versions (npm registry, verified)**

| Package | Latest | Needs Node |
|---|---|---|
| typescript | 7.1.2 (we pin 6.0.3, see Part C) | >=16.20 |
| react | 19.3.1 | - |
| vite | 8.4.6 | ^20.19 or >=22.12 |
| tailwindcss, @tailwindcss/vite | 4.3.5 | - |
| react-router | 8.5.5 | **>=22.22** |
| express | 5.3.0 | >=18 |
| mongoose | 9.13.6 | >=20.19 |
| zod | 4.6.7 | - |
| @langchain/langgraph | 1.8.2 | >=18 |
| @langchain/core | 1.5.7 | >=20 |
| playwright, @playwright/test | 1.66.1 | >=20 |
| vitest | 5.1.2 | ^22.12, ^24 or >=26 |
| eslint | 10.17.0 | ^20.19, ^22.13 or >=24 |
| typescript-eslint | 8.77.0 | - |
| groq-sdk | 1.6.0 | - |
| ollama | 0.6.4 | - |
| mongodb-memory-server | 12.1.0 | >=20.19 |
| helmet | 9.0.0 | >=22 |
| express-rate-limit | 8.7.6 | >=16 |

Exact versions are pinned when each package is first installed. Node LTS
lines today: 26 (v26.15.1), 24 (v24.24.0), 22 (v22.24.0).

**Free limits (official docs, verified unless marked)**

| Service | Limit | Effect on the design |
|---|---|---|
| GitHub Actions | Standard runners are free in public repos. The repo is public. | The agent can run at no cost. |
| GitHub runner | `ubuntu-latest` in a public repo: 4 CPU, 16 GB RAM, 14 GB disk. | Enough for a browser, the shop and MongoDB. |
| GitHub dispatch API | `POST /repos/{owner}/{repo}/actions/workflows/{id}/dispatches`. Up to 25 inputs. Returns `200` with `workflow_run_id`, `run_url`, `html_url`. | We get the GitHub run ID straight from the trigger call. |
| GitHub API | 5,000 requests per hour with a personal access token. | Far more than we need. |
| Render free web service | 0.1 CPU, 512 MB RAM. Sleeps after 15 minutes without traffic. Takes about 1 minute to wake. 750 hours per month. Disk is wiped on restart. Render may restart it at any time. | "Server is waking up" message. Nothing important is kept in memory or on disk. |
| MongoDB Atlas free cluster | 0.5 GB storage, 500 connections, 100 operations per second, 10 GB in and 10 GB out per 7 days. Pauses after 30 days with zero connections. | Size caps and auto-delete. A keep-alive ping. |
| Vercel Hobby | 100 GB data transfer per month, 100 deployments per day, 120 second limit on proxied requests. | The browser calls the Render API directly. We do not proxy the live stream through Vercel. |
| Groq models | Production chat models: `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `llama-3.3-70b-versatile`, `llama-3.1-8b-instant`. Only the two `gpt-oss` models of these support strict JSON schema output. | Default `LLM_MODEL=openai/gpt-oss-120b`. |
| Groq rate limits | The official page shows `gpt-oss` at **10 requests per minute, 100 requests per day, 8,000 tokens per minute, 200,000 tokens per day**. Limits are per organisation. A `429` reply carries a `retry-after` header in seconds. | See risk R1. This is the tightest limit in the project. |

**Still unverified - each has a stage where it gets checked**

- Whether the Groq numbers above are the Free plan numbers. The page text was
  ambiguous between Free and Developer. The owner should read the Limits page
  in the Groq console (setup checklist, step 5).
- The fine-grained token permission needed for the dispatch call. Expected
  "Actions: Read and write" on this one repo. Checked in Stage 1.
- Whether Render free allows long Server-Sent Events connections. Checked in
  Stage 1. Polling is the fallback either way.
- Whether Atlas free supports TTL indexes. Checked in Stage 1. The fallback
  is a small cleanup job in the API.
- Whether signed-out visitors can download GitHub Actions artifacts. We
  assume no, so the UI never depends on them.
- `page.getByRef()` in Playwright for acting on snapshot references. Checked
  in Stage 3. The fallback is role and name locators.
- ~~Whether `typescript-eslint` 8.77 supports TypeScript 7.1.~~ Checked in
  Stage 1: it does not (it needs TypeScript below 6.1). TypeScript is pinned
  to 6.0.3.

### 2. Architecture

```mermaid
flowchart LR
  V["Visitor browser"]
  subgraph Vercel
    W["apps/web<br/>React + Vite"]
  end
  subgraph Render["Render free"]
    A["apps/api<br/>Express"]
  end
  DB[("MongoDB Atlas<br/>free cluster")]
  subgraph GH["GitHub Actions - ubuntu runner"]
    O["Runner script"]
    S["apps/demo-shop<br/>+ local MongoDB"]
    AG["packages/agent<br/>LangGraph + Playwright"]
    VF["Verifier<br/>no AI"]
  end
  L["Groq API<br/>or Ollama locally"]

  V --> W
  W -- "1. POST /api/runs (bugId only)" --> A
  A -- "2. dispatch (runId, bugId)" --> GH
  O --> S
  O --> AG
  AG -- "browser actions" --> S
  AG -- "one JSON action at a time" --> L
  AG -- "steps + assertion" --> VF
  VF -- "runs test 3x bug ON, 3x bug OFF" --> S
  O -- "3. HMAC-signed events and screenshots" --> A
  A --> DB
  A -- "4. Server-Sent Events, polling fallback" --> W
```

**One run, in order**

1. The visitor picks a planted bug and clicks Reproduce. The browser sends
   only a `bugId`.
2. The API checks rate limits, creates a `Run` with status `QUEUED`, and calls
   the GitHub dispatch API with `runId` and `bugId`. It saves the returned
   GitHub run ID.
3. The runner starts a local MongoDB and a fresh demo shop with that bug's
   flag turned on.
4. The agent asks the LLM to turn the report text into steps, an expected
   result and a reported result.
5. The agent loop runs: read the accessibility tree, ask for ONE action as
   JSON, validate it with Zod, execute it, observe, repeat. It stops at 20
   actions.
6. After each step the runner sends the step and a compressed screenshot to
   the API as a signed callback.
7. The API saves the event and pushes it to the browser over Server-Sent
   Events.
8. The agent ends with structured steps and one assertion. A fixed template
   turns them into a Playwright test file.
9. The verifier runs that test 3 times with the bug ON and 3 times with the
   bug OFF. No AI is involved.
10. The runner sends the final status, test code, video and logs.
11. The UI shows the timeline, test code, video, console errors, network calls
    and a link to the GitHub Actions log.

### 3. Key decisions and the reason for each

1. **The agent runs in GitHub Actions, not on Render.** A browser needs far
   more than 512 MB of RAM and 0.1 CPU. A public-repo runner gives 4 CPU and
   16 GB for free, and every run starts from a clean machine.
2. **The API only stores and relays.** It never runs a browser or calls the
   LLM. That keeps it small enough for the free Render instance.
3. **The database is the source of truth, memory is not.** Render can restart
   or sleep at any time. Rate-limit counts, seen event IDs and run state all
   live in MongoDB. The live stream uses an in-process emitter only as a
   shortcut, and the browser can always catch up from the database.
4. **Visitors send a `bugId` and nothing else.** The API checks it against a
   fixed list. There is no field for a URL, repo, code or free text, so there
   is nothing to inject.
5. **The LLM picks from a closed menu.** Each action is one of seven types,
   checked by a Zod schema. Anything else is rejected before it runs.
6. **The LLM never writes code.** It fills in structured data. A fixed
   template writes the test. The template can only produce a small set of
   Playwright calls, so the test cannot do anything unexpected.
7. **Success is decided by test runs only.** The agent saying "I reproduced
   it" changes nothing. Only "fails 3/3 with the bug ON and passes 3/3 with
   the bug OFF" gives `REPRODUCED`.
8. **The agent is boxed in at the network level, in two layers.** Layer one
   checks every request the page starts and aborts any that is not for the
   shop. A Stage 1 test showed its gap: when an allowed URL answers with a
   redirect, the browser follows it without a new check. So layer two tells
   the browser to send all traffic through a proxy that does not exist,
   except traffic to the shop's exact host and port. Even if page text tricks
   the LLM, the browser cannot leave the shop.
9. **The agent process does not know the answer.** The runner script starts
   the shop with the bug flag. The agent gets only the report text and the
   shop URL. It never gets the `bugId`, the flag name or the source code.
10. **Two kinds of locator.** While exploring, the agent points at elements
    using short references from the accessibility snapshot. These only last
    for one snapshot. So when an action runs, the executor also records a
    stable locator (role and accessible name). The generated test uses only
    stable locators.
11. **Callbacks are signed from Stage 1.** An open write endpoint on a public
    URL is unsafe even for a day, so the signature check ships with the first
    deployment.
12. **Recorded runs are static files in the web app.** They are exported from
    a real run by a script, never written by hand, and always labelled
    "Recorded". They load from Vercel, so they work when the API is down.

### 4. Folder structure

```text
reprolab/
  CLAUDE.md
  README.md
  LICENSE
  .gitignore
  .env.example                 names of every variable, no values
  .nvmrc                       Node version
  package.json                 npm workspaces and root scripts
  tsconfig.base.json           strict TypeScript settings shared by all
  eslint.config.js
  docs/
    PLAN.md                    this file
    ARCHITECTURE.md            Stage 6
    DEMO_SCRIPT.md             Stage 6
  .github/workflows/
    ci.yml                     lint, typecheck, tests on every push
    reproduce.yml              the agent run, triggered by the API
    keepalive.yml              weekly ping so Atlas does not pause
  apps/
    web/                       React, Vite, Tailwind
      public/recorded/         exported real runs, labelled "Recorded"
      public/benchmark.json    real benchmark numbers from Stage 6
      src/
        pages/                 Home, LiveRun, RunHistory, Benchmark, HowItWorks
        components/            Timeline, StepCard, CodeBlock, StatusBadge ...
        hooks/                 useRunStream (SSE with polling fallback) ...
        lib/                   api client, theme
    api/                       Express, Mongoose, Zod
      src/
        routes/                public routes and runner callback routes
        models/                Run, Step, Artifact, SeenEvent
        services/              github dispatch, rate limits, run stream, cleanup
        middleware/            hmac check, error handler, request limits
        config.ts              reads and validates environment variables
    demo-shop/                 small MERN shop
      server/                  Express API, bug flags, seed data
      client/                  React shop UI
      tests/                   proves each bug with its flag ON and OFF
  packages/
    shared/                    Zod schemas and types used everywhere
      src/                     bug catalog, action schema, event schema,
                               status enums, HMAC sign and verify helpers
    agent/
      src/
        graph/                 LangGraph nodes and state
        llm/                   provider interface, Groq, Ollama, fake (tests)
        browser/               snapshot, action executor, origin guard
        testgen/               fixed Playwright test template
        verifier/              runs the test, classifies the result
        runner/                entry point used by the workflow
        trace/                 saves every prompt, reply and action to disk
  scripts/
    benchmark.ts               Stage 6
    export-recorded-run.ts     Stage 6
```

### 5. Schemas

**Database (Mongoose). Fields marked `+` are additions to the original list,
each with a reason.**

`Run`

| Field | Type | Notes |
|---|---|---|
| `bugId` | string | One of the fixed catalog IDs |
| `status` | enum | `QUEUED`, `RUNNING`, `REPRODUCED`, `NOT_REPRODUCED`, `FLAKY`, `ERROR` |
| `stage` + | enum | `setup`, `planning`, `exploring`, `verifying`, `done`. Lets the UI show progress during a run of several minutes. |
| `createdAt`, `startedAt`, `finishedAt` | dates | |
| `githubRunId`, `githubRunUrl` + | number, string | From the dispatch reply |
| `result` | object | `{ bugOn: ["fail","fail","fail"], bugOff: ["pass","pass","pass"], testCode }` |
| `failureReason` | string | Plain-English reason for anything that is not `REPRODUCED` |
| `plan` + | object | `{ steps[], expected, reported }` from flow step 4 |
| `llmProvider`, `llmModel` + | string | So results are honest about what produced them |
| `ipHash` + | string | Salted hash of the visitor IP, for rate limits. The raw IP is never stored. |
| `expiresAt` + | date | Used by the auto-delete index |

`Step`

| Field | Type | Notes |
|---|---|---|
| `runId` | ObjectId | Indexed with `number`, unique together |
| `number` | int | 1 to 20 |
| `action` | object | The validated action JSON |
| `reason` | string | The LLM's short reason, capped at 300 characters |
| `observation` | string | What happened, capped at 1,000 characters |
| `screenshot` | binary | JPEG, capped at 100 KB |
| `url` +, `durationMs` +, `createdAt` + | | For the timeline |
| `expiresAt` + | date | Auto-delete |

`Artifact`

| Field | Type | Notes |
|---|---|---|
| `runId` | ObjectId | |
| `type` | enum | `video`, `test_code`, `console_log`, `network_log` |
| `size` | int | Bytes, checked against the cap for its type |
| `data` | binary | Video up to 5 MB, logs up to 200 KB each |
| `contentType` +, `expiresAt` + | | |

`SeenEvent` + (needed to reject duplicate callbacks)

| Field | Type | Notes |
|---|---|---|
| `eventId` | string | Unique index |
| `expiresAt` | date | Deleted after 1 day |

**Storage budget.** Worst case per run is about 7 MB (20 screenshots at
100 KB, one 5 MB video, logs). A normal run should be 2 to 3 MB. Rules: delete
run data after 7 days, and never keep more than 40 runs. Worst case is then
about 280 MB of the 512 MB limit.

**Shared Zod schemas (`packages/shared`)**

```text
BugId        enum of 6 ids: 5 planted bugs + 1 false report
Bug          { id, title, reportText }        public catalog, no flag names

Action       one of:
  goto       { type, path, reason }           path only, never a full URL
  click      { type, ref, reason }
  fill       { type, ref, text, reason }
  select     { type, ref, value, reason }
  press      { type, key, reason }            key from a short allowed list
  finish     { type, assertion, reason }
  give_up    { type, reason }

Assertion    { ref, matcher, expected }
  matcher    enum: toHaveText, toContainText, toHaveValue, toHaveCount,
             toBeVisible, toBeHidden, toBeEnabled, toBeDisabled

Plan         { steps: string[], expected, reported }

RunnerEvent  one of:
  stage      { type, stage }
  step       { type, number, action, reason, observation, url, screenshot }
  artifact   { type, artifactType, contentType, data }
  result     { type, status, failureReason, bugOn[], bugOff[], testCode }

CreateRunRequest   { bugId }                  the only public input
```

### 6. API routes

**Public (no login)**

| Method and path | Purpose |
|---|---|
| `GET /api/health` | Wake-up check. Also touches the database. |
| `POST /api/runs` | Body `{ bugId }`. Returns `201 { runId }`. `429` when a limit is hit. `409 { activeRunId }` when a run is already going, so the UI can offer to watch it. |
| `GET /api/runs/:id` | One run with its steps (no image data). Also the polling fallback. |
| `GET /api/runs/:id/events` | Server-Sent Events stream. Each message is the whole current run. Sends a heartbeat every 15 seconds. |
| `GET /api/runs/:id/steps/:n/screenshot` | One JPEG |
| `GET /api/runs` | Stage 5: run history, newest first, paged, no images |
| `GET /api/runs/:id/artifacts/:type` | Stage 5: video or logs |

The bug catalog is not an API route. The web app reads it from
`packages/shared`, so the list of bugs shows even when the API is asleep.

**Why each stream message is the whole run.** A run is small: at most 20 steps
of text. Sending all of it on every change means a lost, repeated or late
message can never leave the page wrong, and a reconnect needs no bookkeeping.
Polling returns the same shape, so the page does not care which one it gets.

**Runner only (HMAC signature required)**

| Method and path | Purpose |
|---|---|
| `POST /api/internal/runs/:id/events` | Stage changes, steps and the final result |
| `POST /api/internal/runs/:id/artifacts` | Stage 5: video, test code and logs |

**Rate limits on `POST /api/runs`**

- One active run at a time for the whole site.
- 2 runs per hour per visitor (by salted IP hash), set by
  `IP_HOURLY_RUN_LIMIT`.
- A daily cap for the whole site, set by `DAILY_RUN_LIMIT`. The default is 2,
  to fit the Groq budget in risk R1.
- While Stage 1 is being tested, Render sets these to 10 and 20. Stage 1 runs
  use no AI, so they cost nothing. They go back to 2 in Stage 4.
- All counts come from the `Run` collection, so they survive a restart.

**Stuck runs.** If no callback arrives for 15 minutes, the API marks the run
`ERROR` with reason "runner did not report back". The workflow also has a
15-minute timeout.

### 7. Callback security

Each callback from the runner carries three headers:

```text
X-Repro-Timestamp   seconds since 1970
X-Repro-Event-Id    a new random UUID per event
X-Repro-Signature   HMAC-SHA256(secret, timestamp + "." + eventId + "." + rawBody)
```

The API rejects the callback when any of these is true:

1. The signature does not match. The comparison is constant-time.
2. The timestamp is more than 5 minutes away from the server clock.
3. The body fails the Zod schema or is over the size cap.
4. The run id inside the signed body differs from the run id in the URL.
5. The event ID was seen before (unique index on `SeenEvent`).
6. The run does not exist or is already finished.

Nothing is written to the database until checks 1 to 4 have passed.

The shared secret lives in GitHub Secrets and in Render's environment. It is
never a workflow input, never logged and never sent to the browser.

In the workflow file, `runId` and `bugId` are passed to scripts through
environment variables, not pasted into shell commands. `runId` must match 24
hex characters and `bugId` must be in the fixed list. The API address is a
repository variable, not an input.

### 8. Verifier result table

The generated test has two parts: setup steps, then one labelled assertion.
Before the assertion, the template checks that the target element exists. So
a missing element fails in setup, not on the assertion.

Each of the 6 test runs gets a fresh shop process and a fresh database.

| What happened | Status |
|---|---|
| Bug ON: 3/3 fail on the labelled assertion. Bug OFF: 3/3 pass. | `REPRODUCED` |
| The 3 runs disagree with each other, in either mode. | `FLAKY` |
| Bug ON: the test passes. | `NOT_REPRODUCED` |
| Bug OFF: the test fails. The test is wrong, not the app. | `NOT_REPRODUCED` |
| The test fails in setup: missing element, timeout or crash. | `NOT_REPRODUCED` |
| The agent gives up or uses all 20 actions. | `NOT_REPRODUCED` |
| The shop will not start, the LLM is unreachable or the runner times out. | `ERROR` |

For the false report there is no flag, so "bug ON" and "bug OFF" are the same
healthy app. No test can fail in one and pass in the other, so the result can
only be `NOT_REPRODUCED`. That is the correct answer for it.

### 9. Planted bugs

Each is controlled by a flag read by the demo shop's server at startup, for
example `BUG_FLAGS=coupon-not-restored`.

| # | Report | Flag ON behaviour |
|---|---|---|
| 1 | Removing a coupon does not restore the total | The server keeps the discount after the coupon is removed |
| 2 | Changing quantity does not update the subtotal | The server returns the old subtotal |
| 3 | Search fails when the text has trailing spaces | The server does not trim the query |
| 4 | An out-of-stock item can still be added to the cart | The server skips the stock check |
| 5 | Cart is lost after a page refresh | The server does not find the saved cart on a new page load |
| 6 | False report: "I was charged for shipping on an order of $50" | No flag. The shop works correctly: shipping is free from $50.00. |

The shop stays small on purpose: about 8 products, one page each for list,
product, cart and checkout. A small page means a small accessibility tree,
which saves LLM tokens.

### 10. Risks

| # | Risk | Plan |
|---|---|---|
| R1 | **Groq's free limits are very tight.** One agent step needs about 4,000 tokens (my estimate). At 8,000 tokens per minute that is 2 steps per minute, so a 20-action run takes about 10 minutes. At 200,000 tokens per day that is about 2 full live runs per day. | **Decided 2026-12-24: Groq only for now.** Keep snapshots small, pace requests, obey `retry-after`, cap daily runs, and make recorded runs the main showcase. The provider interface stays, so a fallback can be added later without a redesign. |
| R2 | A run takes several minutes: runner queue, install, agent, 6 test runs. | Cache npm and browser downloads. Show the current stage in the UI. Offer the recorded run while waiting. |
| R3 | Render sleeps and may restart at any time. | Wake-up message. All state in MongoDB. Stream resumes with `Last-Event-ID`. Polling fallback. |
| R4 | Storage fills the 0.5 GB cluster. | Size caps per file, 7-day auto-delete, 40-run cap. |
| R5 | Atlas pauses after 30 days with no connections. | Weekly keep-alive workflow that calls `/api/health`. GitHub may switch off scheduled workflows in quiet repos (unverified), so the README also says how to resume the cluster by hand. |
| R6 | Abuse of the Reproduce button. | Limits in section 6. Only a `bugId` is accepted. |
| R7 | Forged or replayed callbacks. | Section 7. |
| R8 | Page text tries to instruct the LLM. | Closed action menu, Zod checks, network block to the shop only, page text marked as data in the prompt. The worst case is one wasted run. |
| R9 | The LLM returns bad JSON or loops. | Strict JSON schema mode, Zod check, at most 2 retries, 20-action cap, repeated-action detection. |
| R10 | The test is flaky for reasons that are not the bug. | Fresh shop and database per test run. Web-first assertions. 3 runs each way. `FLAKY` is reported honestly. |
| R11 | A secret leaks. | `.env` is gitignored. `.env.example` has names only. Config is validated at startup. Logs never print headers or tokens. The GitHub token is fine-grained: one repo, Actions only. |
| R12 | New major versions (TypeScript 7, Vite 8, Express 5, Zod 4) differ from older tutorials. | Read the current docs at install time. Pin exact versions. |
| R13 | The benchmark in Stage 6 needs many runs, which the Groq daily limit cannot supply in one day. | Run it over several days, or run it locally with Ollama and say so in the report. |

### 11. Setup checklist

Nothing here is needed until Stage 1. Click-by-click steps come with the stage
that needs each item.

| # | What | Needed in | Where the secret goes |
|---|---|---|---|
| 1 | **Upgrade Node.** This computer has v22.16.0. `react-router` 8 needs 22.22 or newer. Install Node 24 LTS. | Stage 1 | - |
| 2 | MongoDB Atlas account and one free cluster. Gives `MONGODB_URI`. | Stage 1 | Render |
| 3 | Render account and one free web service for `apps/api`. | Stage 1 | - |
| 4 | Vercel account (Hobby) and one project for `apps/web`. | Stage 1 | - |
| 5 | Groq account. Create an API key. **Read the Limits page and note the Free plan numbers for `openai/gpt-oss-120b`.** | Stage 4 (limits: now) | GitHub Secrets |
| 6 | GitHub fine-grained token: this repo only, Actions read and write. | Stage 1 | Render |
| 7 | A random callback secret, made with one command. | Stage 1 | Render and GitHub Secrets |
| 8 | Ollama on this computer, optional, for free local agent runs. | Stage 4 | - |

**Where every setting lives**

| Place | Settings |
|---|---|
| Render environment | `MONGODB_URI`, `GITHUB_TOKEN`, `GITHUB_REPO`, `RUNNER_CALLBACK_SECRET`, `WEB_ORIGIN`, `IP_HASH_SALT`, `DAILY_RUN_LIMIT` |
| GitHub Actions secrets | `RUNNER_CALLBACK_SECRET`, `GROQ_API_KEY` |
| GitHub Actions variables | `API_BASE_URL`, `LLM_PROVIDER`, `LLM_MODEL` |
| Vercel environment | `VITE_API_BASE_URL` (public address, not a secret) |
| Local `.env` (gitignored) | Copies of the above for local runs |

### 12. Open questions for the owner

1. **Groq budget (risk R1). Decided 2026-12-24: Groq only for now.** About 2
   live runs per day. The recorded run carries most demos. Two options were
   set aside and can be picked up later through the provider interface:
   - Ollama on the runner as a fallback when the Groq budget is used up.
     Free and unlimited, but slower and less accurate.
   - Another free LLM provider, after checking its limits.

   Still to do: the owner reads the Limits page in the Groq console and
   confirms the Free plan numbers for `openai/gpt-oss-120b`.
2. **Node upgrade.** OK to move this computer to Node 24 LTS before Stage 1?
3. **False report wording.** Is "free shipping is not applied" a good false
   report, or is there a better one?

---

## Part C - Stage 1 as built

Built on 2026-12-24. All of it runs and is tested on a local machine. The
live deployment is the remaining step: see [SETUP.md](SETUP.md).

### What exists

- `packages/shared`: the bug catalog, Zod schemas, limits, HMAC sign and verify.
- `apps/api`: health, start a run, read a run, live stream, screenshots, and
  the signed callback route. Rate limits, the one-active-run rule and
  stuck-run handling all live in MongoDB.
- `packages/agent`: the runner script. In Stage 1 it serves a one-page test
  site on the runner's own localhost, opens it in Chromium, takes a
  screenshot and reports back. No AI.
- `apps/web`: one page with the button, a wake-up message, live progress and
  the screenshot. Dark and light follow the system setting.
- `.github/workflows`: `reproduce.yml` (the run) and `ci.yml` (lint, types,
  tests, web build).
- `render.yaml` and `apps/web/vercel.json`: deployment settings, no secrets.

### Changes from the Stage 0 plan, and why

| Change | Why |
|---|---|
| TypeScript pinned to 6.0.3, not 7.1 | `typescript-eslint` 8.77 only supports TypeScript below 6.1. |
| A `SMOKE_OK` status was added | The deployment check is not a bug reproduction. Calling it `REPRODUCED` would be a fake result. The API refuses `REPRODUCED` for it. |
| Stream messages carry the whole run. `Last-Event-ID` and `steps?after=n` were dropped. | Simpler and cannot get out of sync. See section 6. |
| The run id is inside the signed body | The URL is not signed, the body is. Without this, a captured callback could be pointed at another run. |
| `Run.active` with a unique index | Lets the database itself refuse a second active run when two requests race. A test fires 5 at once and exactly 1 wins. |
| `Run.lastActivityAt` | To spot a runner that went silent. Checked on reads and on new runs, so no background timer is needed on a server that sleeps. |
| The browser guard has two layers | A test found that request interception alone misses redirects. See decision 8. |
| The page opened in Stage 1 is on the runner's localhost | Even the deployment check never opens a public website. The page shows the run id and time, so each screenshot is provably fresh. |
| A bash "report failure" step in the workflow | If install or build fails, Node cannot report it. Bash, openssl and curl can. Its signature was checked against the Node signer. |
| Actions pinned to full commit ids | GitHub's security guide recommends it. A moved tag cannot change what runs. |
| `mongodb-memory-server-core` instead of `mongodb-memory-server` | The full package downloads a database during `npm install`, which would slow every Render build. |
| `keepalive.yml` not added yet | It needs the live API address. It moves to Stage 5. |
| Run-history cap of 40 not added yet | There is no history page yet. The 7-day auto-delete is in place. It moves to Stage 5. |

### Test results (local, 2026-12-24)

| Check | Result |
|---|---|
| `npm run lint` | Clean |
| `npm run typecheck` | Clean |
| `npm test` | 191 tests pass in 13 files |
| Local end-to-end run in a browser | Passed in 3 seconds, screenshot shown |
| Render, Vercel and runner build commands in a clean copy | All three succeed |

The API tests use a real in-memory MongoDB, and the browser tests use a real
Chromium. Nothing about the database or the browser is faked.

### Still to verify on the live deployment

1. The GitHub token permission ("Actions: Read and write") starts the workflow.
2. The dispatch call returns the GitHub run id (API version `2026-03-10`).
3. Render's free plan keeps a Server-Sent Events connection open. If not,
   the page falls back to polling by itself.
4. `TRUST_PROXY_HOPS=1` gives each visitor their own IP on Render.
5. Atlas deletes expired documents (TTL indexes) on the free cluster.
6. How long a real run takes from click to screenshot.

### Checked on the live deployment (2026-12-25)

The site went live at <https://reprolab-six.vercel.app> with the API at
`https://reprolab-api.onrender.com`. One deployment check was run there.

| # | Result |
|---|---|
| 1 | **Confirmed.** The API started the workflow with that token. |
| 2 | **Confirmed.** The run page linked to the real GitHub Actions run. |
| 3 | **Partly.** The page showed "Live stream" 7 seconds in, and the steps arrived without a reload. Whether it stayed on the stream for the whole run, or fell back to polling, was not checked. |
| 4 | Not checked yet. |
| 5 | Not checked yet. It needs a run older than 7 days. |
| 6 | **51 seconds** for the deployment check, from click to "Passed" with a screenshot. A bug-report run has not been timed. |

Also confirmed live: `/api/health` returns `{"ok":true}`, an unsigned
callback gets 401, and the API sends the web app's address in its CORS header.
Atlas accepts connections only from Render's two Oregon address ranges. Those
ranges are shared by all Render customers in that region, so the database
password is still what protects the data.

---

## Part D - Stage 2 as built

Built on 2026-12-25. Done-when: "tests prove every bug works with its flag ON
and OFF". They do, at two levels.

### What exists

`apps/demo-shop`: a small shop. One server serves both the API and the pages,
so the shop is one address.

- 8 products, one of them out of stock. Search, cart, quantity, one coupon
  (`SAVE10`, 10% off), shipping ($5.00, free from $50.00), checkout, order.
- All money is whole cents, never decimals.
- `flags.ts` names the five bug flags. The server reads them once at start.
- Every planted bug is one marked `if (flags.has(...))` in `app.ts`.
  `pricing.ts` holds the correct price rules and reads no flag at all.
- `startShop()` gives a fresh shop: its own new database, the fixed products,
  empty carts. Two shops can run in one process and share nothing.

### How each bug works

| Flag | What the server does wrong | What a visitor sees |
|---|---|---|
| `coupon-not-restored` | On coupon removal, the amount it took off stays on the cart | Subtotal $30.00, shipping $5.00, no discount line, total $32.00 |
| `quantity-subtotal-stale` | The stored subtotal is not refreshed after a quantity change | Line total $36.00, subtotal still $12.00 |
| `search-trailing-space` | Spaces at the end of the search text are not removed | "mug " finds nothing, "mug" finds 2 |
| `out-of-stock-addable` | The button is offered and the stock check is skipped | "Out of stock" item has a working Add button |
| `cart-lost-on-refresh` | Each page load gets a brand new session | Cart count goes from 1 to 0 after a refresh |

Bug 4 needed care. If the page itself disabled the button, no server flag
could make the bug reachable. So the server decides whether the button is
offered (`canAddToCart`), and the page obeys.

### How the tests prove it

1. **API level** (`bugs.api.test.ts`): six flows (five bugs and the false
   report) are each run against six shops (no bugs, and each flag alone).
   That is 36 runs. A flow must see the wrong result only when its own flag
   is on, and the right result in every other shop. This also proves that
   one bug never leaks into another report.
2. **Browser level** (`bugs.e2e.test.ts`): each report is acted out in a real
   Chromium on the real pages, once with the flag off and once with it on.
   Elements are found by role and visible name, the way a screen reader
   finds them. The false report is also run with every flag on.
3. The accessibility tree is checked: every control has a name, and the
   products page stays under about 1,000 tokens.

### How to test it yourself

```bash
npm test                                     # everything
npx vitest run --project demo-shop           # only the shop: 109 tests
npm run shop -- --bugs=coupon-not-restored   # then open http://localhost:4400
```

By hand with that flag: add Blue Mug, open the cart, apply `SAVE10`, then
remove the coupon. The page shows subtotal $12.00 and shipping $5.00 but a
total of $15.80.

### Changes from the plan

| Change | Why |
|---|---|
| The bug catalog in `packages/shared` still lists only the deployment check | Adding the bugs there would let the live site accept runs the runner cannot do yet. They are added in Stage 5. |
| The shop's default port is 4400 | 4000 was taken on the owner's computer. |
| No stock is taken off when an order is placed | Less changing state, so every run starts from exactly the same shop. |
| The shop uses its own tiny router, not `react-router` | Four screens do not need a library, and `react-router` 8 needs a newer Node than the owner has. |

---

## Part E - Stage 3 as built

Built on 2026-12-25. Done-when: "it accepts correct tests and rejects wrong
or flaky ones". It does, on a real shop with the real Playwright test runner.

### What exists

- `packages/shared/src/testSpec.ts`: a test described as data. Steps from a
  closed list (`goto`, `click`, `fill`, `select`, `press`), three kinds of
  locator (test id, role and exact name, label), and one assertion with one
  of eight matchers.
- `packages/agent/src/testgen/template.ts`: the fixed template that turns a
  spec into a Playwright test file. Every text value goes through
  `JSON.stringify`, so it can only ever be a string.
- `packages/agent/src/verifier/runTest.ts`: runs the generated file once with
  the real `playwright test` command and reads its JSON report.
- `packages/agent/src/verifier/decide.ts`: the rules that turn six outcomes
  into a verdict. A pure function.
- `packages/agent/src/verifier/verify.ts`: runs the test 3 times with the bug
  on and 3 times with it off, a fresh shop for every run.

### How a failure is classified

The generated test has named steps: `SETUP 1..n`, then `TARGET`, then
`ASSERTION`. `TARGET` checks that the element exists before it is judged.

| What the report shows | Outcome |
|---|---|
| The test passed | `pass` |
| The step named `ASSERTION` failed | `assertion_fail` |
| Any other step failed, or the test timed out | `setup_fail` |
| No report, no test, or the runner hung | `crash` |

So a missing element fails in `SETUP` or `TARGET`, never in `ASSERTION`. That
is how "a missing element, timeout or crash does not count" is enforced.

The verdict rules are in section 8. One addition: for the false report, "bug
on" and "bug off" are the same shop. Two identical shops cannot honestly
differ, so a difference there is `FLAKY`, never `REPRODUCED`.

### What the tests prove

| Test | Result |
|---|---|
| A handwritten correct test for each of the 5 bugs | `REPRODUCED`, 3/3 and 3/3 |
| The coupon test against a shop with a different bug | `NOT_REPRODUCED` |
| The false report, with a correct test and with a wrong claim | `NOT_REPRODUCED` both times |
| A test that passes even with the bug on | `NOT_REPRODUCED` |
| A test with a wrong expected value | `NOT_REPRODUCED` (fails on the healthy shop) |
| A step that clicks something that does not exist | `NOT_REPRODUCED` |
| An assertion on an element that is missing | `NOT_REPRODUCED` |
| A shop that only sometimes has the bug | `FLAKY` |
| The runner throws, or the shop will not start | `ERROR` |
| All 4,096 combinations of six outcomes | Exactly one gives `REPRODUCED` |
| Nine strings that try to break out of their quotes | The generated file parses, and the code around the strings is unchanged |
| A spec full of code-like text, run for real | Runs as plain text and passes |

### Things found and decided while building it

1. **A wait after every step, as a precaution.** A script does not wait to
   see the result of a click the way a person does. "Click Add to cart, then
   reload" could in theory reload before the click's request is sent. So the
   template waits after every step until the page has no request in flight.
   To be honest about it: I tried the test without the wait and it passed 5
   of 5 times on this computer. The wait stays because that kind of failure
   depends on timing and would show up as a flaky test on a slower machine.
2. **My shop had an unplanted bug.** Two fast clicks could both read the old
   cart, and one change was lost with a server error. A test showed 3 of 5
   requests failing. Changes from one visitor now wait in line.
3. **The agent's code must not be able to learn the flag.** A lint rule now
   fails the build if anything in the agent package, other than the runner
   and tests, imports the demo shop.

### How to test it yourself

```bash
npx vitest run --project agent packages/agent/src/verifier   # about 2 minutes
```

Each verification is six real browser runs, which is why it takes a while.

### Changes from the plan

| Change | Why |
|---|---|
| Locators are data (`testId`, `role`, `label`), not CSS or XPath | A closed list is safer and reads better in the final test. |
| The test is run with the real `playwright test` command | The file the visitor sees is the very file that was verified. |
| The test process gets a minimal environment | The callback secret and the LLM key are never passed to it. |
| Runs go 3 at a time | One verification takes about 15 seconds instead of 40. |

---

## Part F - Stage 4 as built

Built on 2026-12-25. Done-when: "it reproduces bug 1 from start to finish".

**Honest status: the agent is built and tested, but it has not been run with
a real AI model.** This computer has no Groq key and no Ollama. Every test
below uses a scripted stand-in for the model. With that stand-in, bug 1 goes
from report to `REPRODUCED` through the real browser, the real shop and the
real verifier. The stage is finished only when `npm run agent` does the same
with a real model. That needs a Groq key (setup checklist, step 5).

### What exists

- `llm/`: one small provider interface, with Groq, Ollama and a scripted
  stand-in behind it. `askJson` asks for JSON, checks it with Zod, and asks
  again at most twice.
- `browser/snapshot.ts`: the page as an accessibility tree with element ids.
  Cut at about 1,500 tokens.
- `browser/executor.ts`: runs one action. `browser/stableLocator.ts`: swaps
  a short-lived element id for a locator a test can use.
- `graph/agent.ts`: the loop, as a LangGraph graph:
  `makePlan -> observe -> decide -> act`, and back to `observe` until there
  is an outcome.
- `graph/finish.ts`: turns the model's final assertion into its stable form.
- `trace/trace.ts`: every prompt, reply, action and result, one JSON object
  per line.
- `runner/reproduce.ts`: one whole run: explore, then verify.
  `runner/bugs.ts`: which flag plants which report. `runner/local.ts`: the
  `npm run agent` command.

### How the rules are enforced

| Rule | Where it is enforced |
|---|---|
| Only seven action types | A Zod schema. Anything else is rejected before it runs. |
| Only the shop may be opened | `goto` takes a path that must start with one slash. The browser is also locked to the shop at the network level. |
| At most 20 actions | Counted in the graph. Failed actions count too. |
| Retry invalid JSON at most twice | `askJson`: three tries, then the run ends as `ERROR`. |
| Back off on rate limits | The Groq provider: a minimum gap between requests, a wait when the "tokens left" header says the next request will not fit, and `retry-after` on a 429. |
| The agent must not see flags or answers | The prompt holds the report text and the page. A test checks every prompt for flag names, bug ids and the shop's address. A lint rule stops agent code importing the shop. |
| Page text is data | The snapshot is fenced and labelled in the prompt. The real protection is the action schema and the network lock: whatever the page says, the model can only pick from seven actions inside the shop. |
| The LLM never writes code | It returns element ids and values. The executor turns them into stable locators, and the template writes the test. |
| The AI never decides success | "finish" only hands over a test spec. A test shows an agent that claims success with a bad test still gets `NOT_REPRODUCED`. |

### Two design points worth knowing

1. **Two kinds of element name.** The model points at elements by ids such
   as `e24`, which are only valid for the newest snapshot. Before a step is
   saved, the id is swapped for the element's role and exact name, or its
   test id. For a check on text, the test id comes first: a table cell
   showing "$12.00" is *named* "$12.00", so finding it by name and then
   checking its text would be circular.
2. **A finish is checked before it is accepted.** If the model's assertion is
   already true on the page, a test built on it would pass and prove
   nothing, so the model is told and must try again. This is a mechanical
   check. It does not decide the result.

### What the tests prove (scripted model, real browser, real shop)

| Test | Result |
|---|---|
| Coupon report, start to finish | Spec with stable locators, then `REPRODUCED` 3/3 and 3/3 |
| Quantity report through `reproduce()` | `REPRODUCED` |
| The model writes nonsense twice, then a valid action | The run continues |
| The model is wrong three times in a row | Run ends as `ERROR` after exactly 3 tries |
| The model repeats one action forever | Stops at 20 actions |
| The model asks for another website, a script, a key combo | Rejected before anything runs |
| Unknown element id, disabled button | Action fails, the model is told why, the run goes on |
| An assertion that is already true | Rejected, the model must try again |
| The false report | The agent gives up, `NOT_REPRODUCED` |
| The agent claims success with a bad test | `NOT_REPRODUCED` |
| The model cannot be reached | `ERROR` |

### How to test it yourself

```bash
npx vitest run --project agent packages/agent/src/graph     # the loop, scripted
npm run agent -- --bug=coupon-total                         # with a real model
```

The second command needs the `.env` file described in the README.

### Changes from the plan

| Change | Why |
|---|---|
| Plain `fetch` instead of the `groq-sdk` and `ollama` packages | Two small HTTP calls. Fewer dependencies, and easy to test with a fake `fetch`. |
| Groq uses JSON mode, not strict schema mode | Strict mode has rules for the schema that could not be tried without a key. JSON mode plus the Zod check and retries is what the plan asks for anyway. |
| The first action (`open /`) is automatic | Every run starts on the first page. Not asking the model saves one request out of a small daily budget. |
| The public bug list still offers only the deployment check | The deployed runner learns to run reports in Stage 5. |

---

## Part G - Stage 5 as built

Built on 2026-12-25. Done-when: "a visitor can complete the full flow on the
live URL".

**Honest status: built, deployed on 2026-12-25 (see the end of Part C), and
the full flow was completed once on the live URL the same day**: one
bug-report run with a real AI model, from the Reproduce button to the verdict,
test, video and logs (see "The first real AI run" in Part H). The other five
reports have not been run live. Locally, picking a report starts a run, the
page follows it live, and without an AI key the run ends with the plain
error "The AI model is not set up on the runner".

### What exists

**Runner** (`packages/agent/src/runner`)
- `main.ts` now runs bug reports as well as the deployment check.
- `report.ts` sends everything as signed callbacks: each stage, the plan and
  the model's name, every step with its screenshot, the video and two logs,
  then the verdict with the verifier's six raw outcomes and the test file.
- The agent's session is recorded as a video. Console warnings and errors,
  and the page's calls to the shop's API, are collected as logs.
- Files are uploaded before the verdict, because a finished run is frozen.
- The workflow gives the secrets only to the one step that runs the agent,
  and saves the full trace as a GitHub artifact for 7 days.

**API**
- `POST /api/internal/runs/:id/artifacts`: signed upload of a video or log.
  The content type is fixed by the artifact type, so an upload can never be
  served as a web page.
- `GET /api/runs`: the history, newest first, a page at a time.
- `GET /api/runs/:id/artifacts/:type`: the video or a log. Answers range
  requests, which video players need.
- A run now carries its plan, the model that made it, the verifier's raw
  outcomes and the generated test.
- Daily limits are split: bug-report runs (2 a day, they spend the AI
  budget) and deployment checks (20 a day, no AI).
- Only the newest 40 runs are kept. Older runs, their steps and their files
  are deleted.

**Web** (`apps/web`)
- Home: the six reports with a Reproduce button each, the deployment check,
  the server status and a link to recorded runs.
- Live run: status, progress through the stages, the verdict with all six
  test outcomes, the generated test with a copy button, the plan, the
  timeline with screenshots, the video, console errors and network calls,
  and a link to the GitHub Actions log.
- Run history, Benchmark, How it works, Recorded runs.
- A dark mode switch that is remembered, a skip link, focus moved to the
  heading on each page change, and loading, empty and error states on every
  page.

### What the tests prove

| Area | Tests |
|---|---|
| A report run as the runner sends it: plan, model, steps (including a failed one), verdict | API |
| A bug report can never end as a passed deployment check | API |
| Artifacts: stored and served byte for byte, range requests, fixed content types, size limits per type, first upload wins, unsigned or late uploads refused | API |
| History: order, step counts, paging, bad queries, empty | API |
| Only the newest runs are kept, and the run in progress is never deleted | API |
| Daily limits are counted separately for reports and checks | API |
| The runner sends stages, plan, steps with screenshots, a real WebM video, both logs and the verdict, in order | Agent (scripted model) |
| A failed file upload does not fail the run | Agent |
| Progress display for every stage of a report run | Web |

### How to test it yourself

```bash
npm run check          # everything
npm run dev            # then open http://localhost:5173
```

With no AI key, clicking Reproduce shows a live run that ends in the error
above. With a `.env` file as described in the README, set the same three
values in your terminal before `npm run dev` and the local run uses the real
model.

### A deploy bug caught by rehearsing the builds

Before committing, each server's exact install and build commands were run
in a clean copy of the repo. The runner's build failed: the demo shop used
`mongoose` and `express` but had never declared them. It worked on this
computer only because npm keeps shared packages in one top-level folder,
where another workspace had put them. On GitHub the runner installs only
some workspaces, so the run would have failed on the first real try.

The fix was to declare them. To stop it happening again, `npm run check:deps`
now fails if any workspace imports a package it has not declared. It runs in
`npm run check` and in CI. It was tried against the old file and reported 16
undeclared imports.

### Changes from the plan

| Change | Why |
|---|---|
| A tiny built-in router instead of `react-router` | Seven routes do not need a library, and `react-router` 8 needs a newer Node than the owner has. |
| The trace is a GitHub artifact, not a database record | It can be large (every prompt), and the free database is small. It holds no secret. |
| The test code travels inside the result event, not as an artifact | It is small text, and the verdict should arrive together with the test that produced it. |
| The Benchmark and Recorded pages show an empty state | Their data must come from real runs. See Part H. |
| `keepalive.yml` is still not added | It needs the live API address. It is in the list of open items. |

---

## Part H - Stage 6 as built, and what is still open

Built on 2026-12-25. Done-when: "report real numbers, including failures".

### What exists

- **Benchmark script** (`npm run benchmark`): runs each report with a real
  model and records what really happened in each run. It saves after every
  run, adds to an existing file made with the same model, and stops when the
  model becomes unavailable. It writes `apps/web/public/benchmark.json`.
- **Recorded runs**: `npm run export-run` saves a finished run from the API as
  static files in the web app. The Recorded pages replay them with no
  server.
- **One recorded run**. It was first a scripted one, and since 2026-12-25 it
  is a real AI run. See the note below.
- **CI** (`ci.yml`): declared-imports check, lint, type checks, all tests and
  the web build on every push.
- **Keep-alive workflow**: calls the health check twice a week so the free
  database is not paused.
- **Docs**: the README, [ARCHITECTURE.md](ARCHITECTURE.md) with diagrams,
  [DEMO_SCRIPT.md](DEMO_SCRIPT.md), and [INTERVIEW.md](INTERVIEW.md).
- **Line endings**: `.gitattributes` keeps text files as LF on every system.

### The scripted recording: read this

The "Watch a recorded run" button has to show something, and no real AI run
exists yet. So one recording was made by running the whole real pipeline on
this computer (the API, signed callbacks, the runner, the shop, a real
browser, the generated test, and all six verification runs) with a fixed
script choosing the actions in place of the AI model.

It is labelled in three places: in the list ("scripted stand-in, no AI"), in
a notice at the top of the run ("No AI was used in this run"), and in the
model line ("scripted / scripted-not-an-ai"). It is not presented as an AI
result anywhere.

**Replaced on 2026-12-25.** The first real AI run on the live site
(`6b2e3f6b9637824c67a2c300`) was saved with `npm run export-run` as
`apps/web/public/recorded/coupon-total-2026-12-25-a2c300`, and the scripted
recording was deleted. The site now ships one recording, and it is a real AI
run. `npm run record-scripted-run` still exists for a fresh copy of the repo
with no AI key, and its output is still labelled as not AI.

### The first real AI run (2026-12-25)

Stage 4's done-criterion was "the agent reproduces bug 1 start to finish".
With the scripted stand-in that was only a rehearsal. This is the real one.

| | |
|---|---|
| Where | The live site, started with the **Reproduce** button |
| Model | `groq` / `openai/gpt-oss-120b`, free tier |
| Report | Checkout total is wrong after I remove a coupon |
| Actions | 7 of the 20 allowed: open the shop, add Blue Mug, open the cart, type SAVE10, apply, remove, finish |
| Assertion the model chose | the order total shows exactly `$17.00` (a $12.00 mug plus $5.00 shipping) |
| Verifier | failed on the assertion 3 of 3 with the bug on, passed 3 of 3 with it off |
| Verdict | `REPRODUCED` |
| Time | 1 min 41 s from click to verdict |
| Evidence | 7 screenshots, a 43-second video, no console errors, 6 network calls |

What this does and does not show:

- The prompts worked with a real model on the first try, with no tuning.
- It is **one run of one report**. It is not a success rate. The other four
  bugs and the false report have not been run with a real model.
- The plan estimated about 10 minutes for a 20-action run. This run needed 7
  actions and took under 2 minutes. A harder report will take longer.
- Groq's real limits for this account were read from its Limits page: 10
  requests and 8,000 tokens a minute, 100 requests and 200,000 tokens a day.
  They match what the code assumes.

### The first benchmark round (2026-12-25)

One run of each report, on the owner's computer, with `groq` /
`openai/gpt-oss-120b`. These are the results as they came out.

| Report | Right answer | Result | Actions | Time | What happened |
|---|---|---|---|---|---|
| Subtotal does not update | Reproduced | **Reproduced** (right) | 5 | 51 s | Failed 3 of 3 with the bug on, passed 3 of 3 with it off |
| Search with a trailing space | Reproduced | Not reproduced (**wrong**) | 6 | 59 s | The agent's test also failed on the healthy shop, so the verifier threw it out |
| Out-of-stock item can be added | Reproduced | Not reproduced (**wrong**) | 8 | 71 s | Same: the test also failed on the healthy shop |
| Cart empty after refresh | Reproduced | Error (**wrong**) | 0 | 40 s | The model gave an invalid element reference 3 times in a row, before its first action |
| Charged for shipping on $50 (the false report) | Not reproduced | **Not reproduced** (right) | 6 | 60 s | The agent did write a test claiming the bug. It failed on the healthy shop too, so the verifier threw it out. |
| Checkout total after removing a coupon | Reproduced | **Reproduced** (right) | 11 | 90 s | Failed 3 of 3 with the bug on, passed 3 of 3 with it off |

**3 of 6 right.** What this does and does not show:

- Six runs are too few to call a success rate. More rounds are needed.
- **The verifier did its job every time.** In three runs the agent handed
  over a test that was wrong, and each time the six real test runs rejected
  it. No wrong test was accepted. That is the rule "the AI never decides
  success" working as designed.
- **The false report was right for the verifier's reason, not the agent's.**
  The agent believed the report and wrote a test for it. It did not notice
  that the shop was correct. The verdict was still right, because the test
  failed on the healthy shop.
- **The agent is the weak part.** Two misses were assertions that are not
  true even on a healthy shop, and one was a badly formed answer. The prompts
  have had no tuning at all. The traces of every run are saved under
  `packages/agent/.runs`, so each miss can be studied.
- The coupon bug took 11 actions here and 7 on the live site this morning.
  The same model does not take the same path twice.

### Real numbers

Measured on 2026-12-25 on the owner's computer.

| What | Number |
|---|---|
| Automated tests | 634 passing, in 38 test files |
| Time for `npm run check` | About 4 minutes |
| All combinations of six verifier outcomes | 4,096 checked. Exactly 1 gives `REPRODUCED`. |
| Flag grid at the API level | 6 flows x 6 shops = 36 runs. Each flow is wrong only under its own flag. |
| One full local run, scripted model | 32 seconds: explore, record video, 6 verification runs |
| Size of that recording | 510 KB: 8 screenshots, a 6-second video, logs |
| CI on GitHub | Passed for all six stages (pushed on 2026-12-25), in about 4 minutes |
| Runs with a real AI model | **7**: one on the live site (the coupon bug, `REPRODUCED` in 1 min 41 s with 7 actions) and six in the first benchmark round |
| Agent accuracy with a real model | **3 of 6 right in the first benchmark round** (one run of each report). See "The first benchmark round" below. Six runs are too few to call a rate. |
| Runs on the live site | **2**: one deployment check (no AI, passed in 51 seconds) and one bug-report run (`REPRODUCED`) |

### Failures and corrections, in the open

Things that went wrong or were wrong while building this.

| What | How it was found | What was done |
|---|---|---|
| Blocking requests in the browser missed server redirects | A test with a second local "foreign" site | A second, network-level lock |
| Fast clicks in the shop lost a cart update with a server error | A test firing 5 requests at once: 3 of 5 failed | Changes per visitor wait in line |
| The shop never declared `mongoose`, `express` and others | Rehearsing the runner's build in a clean copy | Declared them. Added a check that fails on undeclared imports. |
| A LangGraph node was named the same as a state field | The first run of the agent tests: all 17 failed | Renamed the node |
| A doc claimed a test "failed without the wait step" | Trying it: it passed 5 of 5 times | The doc now says the wait is a precaution |
| A commit carried an AI co-author line | The owner saw it on GitHub | Rewritten. A rule now forbids it. |
| The Stage 0 plan assumed TypeScript 7 | The lint tooling refused it | Pinned to 6.0.3 |
| The setup guide was a day old and already wrong | Deploying for real: GitHub had moved token permissions behind a button, Atlas pre-selected a paid cluster, and Vercel offered to deploy all three apps | SETUP.md rewritten from what the screens really show |

### What is still open

Updated on 2026-12-25. One item is left. It needs several days, because the free AI budget allows about 2 full runs a day.

| # | What | Why it matters | How |
|---|---|---|---|
| 1 | ~~Push the branches~~ | Done on 2026-12-25 | |
| 2 | ~~Deploy~~ | Done on 2026-12-25. Stages 1 and 5 are now "done" on the live URL. | |
| 3 | ~~Get a Groq key and read its free limits~~ | Done on 2026-12-25. The real limits are 10 requests and 8,000 tokens a minute, 100 requests and 200,000 tokens a day: exactly what the plan assumed. | |
| 4 | ~~Run the agent with a real model~~ | Done on 2026-12-25: bug 1 was reproduced by a real model on the live site. Stage 4 is done. The other five reports are covered by item 5. | |
| 5 | **Run the benchmark, more rounds** | The first round (2026-12-25) gave 3 of 6. One run of each report is too few. It also showed what to fix first: see "The first benchmark round". | `npm run benchmark`, over several days |
| 6 | ~~Replace the scripted recording~~ | Done on 2026-12-25 with the first real run | |

Six things can only be checked on the live deployment. They are listed at
the end of Part C.

### How to test it yourself

```bash
npm run check                 # everything
npm run dev                   # the site, with the recorded run
npm run record-scripted-run   # makes a scripted recording, about a minute
```

---

## Part I - The redesign, as built

Done on 2026-12-25, after deployment. The full reasoning is in
[DESIGN.md](DESIGN.md). In short:

- The site was audited first. The findings and their numbers are in DESIGN.md.
- Every colour, type size and radius is now a token in
  `apps/web/src/index.css`. Pages are built from the blocks in
  `apps/web/src/components/ui.tsx`.
- The six test runs that decide a verdict are drawn as a "proof grid". It is
  the logo, the home page's opening figure and the verdict on every run.
- No behaviour changed. The API, the agent, the verifier and the data are
  untouched. Only `apps/web` and one line of the test configuration changed.

### Tests added

| What | Why |
|---|---|
| `tokens.test.ts` | Reads the real stylesheet and fails if any text colour is below 4.5:1, or any meaningful shape below 3:1, in either theme |
| `contrast.test.ts` | The contrast formula itself, against known values |
| `proof.test.ts` | The proof grid's cells and its sentence for screen readers. A broken run is never shown as a failure of the assertion. |

### How to test it yourself

```bash
npm run dev                     # then open http://localhost:5173
npx vitest run --project web    # the colour and proof grid tests
```

Things to try: the theme button (top right), a narrow window, the Tab key
through a page, and "Run deployment check" to watch a run go from queued to
passed.

### The second redesign

Later the same day the site was redesigned again around a replay of the real
recorded run. Only `apps/web` and the docs changed. [DESIGN.md](DESIGN.md)
describes the site as it is now.
