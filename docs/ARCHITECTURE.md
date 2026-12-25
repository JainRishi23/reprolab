# Architecture

How ReproLab is put together, and why. Written to be read in ten minutes.

## The parts

```mermaid
flowchart LR
  V["Visitor's browser"]

  subgraph Vercel["Vercel (free)"]
    W["apps/web<br/>React site"]
    R[("Recorded runs<br/>static files")]
  end

  subgraph Render["Render (free)"]
    A["apps/api<br/>Express"]
  end

  DB[("MongoDB Atlas<br/>free cluster")]

  subgraph GH["GitHub Actions: one fresh machine per run"]
    RN["Runner<br/>packages/agent/runner"]
    S["Demo shop + its database<br/>apps/demo-shop"]
    AG["Agent loop<br/>LangGraph + Playwright"]
    VF["Verifier<br/>no AI"]
  end

  L["AI model<br/>Groq, or Ollama locally"]

  V --> W
  W -. "works with the API down" .-> R
  W -- "1. POST /api/runs { bugId }" --> A
  A -- "2. start workflow (runId, bugId)" --> GH
  RN --> S
  RN --> AG
  AG -- "clicks and typing" --> S
  AG -- "one JSON action per turn" --> L
  AG -- "steps + one assertion (data)" --> VF
  VF -- "test: 3x bug on, 3x bug off" --> S
  RN -- "3. signed callbacks:<br/>steps, screenshots, video, verdict" --> A
  A <--> DB
  A -- "4. live stream, or polling" --> W
```

| Part | Where it runs | Why there |
|---|---|---|
| Web site | Vercel | Static files. Free, fast, and recorded runs load with no server. |
| API | Render free plan | It only stores and relays. That fits 0.1 CPU and 512 MB. |
| Database | MongoDB Atlas free cluster | 512 MB. Run data is capped and deleted after 7 days. |
| Agent, shop, verifier | GitHub Actions | A browser needs real CPU and memory. A public repo gets 4 CPUs and 16 GB for free, and every run starts on a clean machine. |
| AI model | Groq free plan | Behind one small interface, so Ollama or another provider can replace it. |

## One run, in order

```mermaid
sequenceDiagram
  autonumber
  participant V as Visitor
  participant W as Web
  participant A as API
  participant G as GitHub Actions
  participant S as Shop (bug on)
  participant L as AI model

  V->>W: Pick a report, click Reproduce
  W->>A: POST /api/runs { bugId }
  A->>A: Rate limits, create run (QUEUED)
  A->>G: Start workflow (runId, bugId)
  W->>A: Open live stream for the run
  G->>S: Start a fresh shop with the bug's flag
  G->>L: Report text -> plan
  G-->>A: signed: stage, plan
  loop At most 20 actions
    G->>S: Read the page (accessibility tree)
    G->>L: Report + plan + history + page -> ONE action
    G->>G: Check the action against the schema
    G->>S: Run the action
    G-->>A: signed: step + screenshot
    A-->>W: whole current run
  end
  G-->>A: signed: video, console log, network log
  Note over G,S: Verifier, no AI: the generated test runs<br/>3 times with the bug on, 3 times with it off,<br/>each on a brand new shop
  G-->>A: signed: verdict + 6 raw outcomes + test file
  A-->>W: final run
```

## The agent loop

The agent is a LangGraph graph with four nodes and one exit.

```mermaid
flowchart LR
  START((start)) --> P["makePlan<br/>report -> steps,<br/>expected, reported"]
  P --> O["observe<br/>read the page as an<br/>accessibility tree"]
  O --> D["decide<br/>ask the model for ONE<br/>action, check it with Zod"]
  D --> X["act<br/>run it, note the result,<br/>take a screenshot"]
  X -- "no outcome yet" --> O
  X -- "finish accepted,<br/>give up, or 20 actions" --> END((end))
```

- **observe** gives the model the page the way a screen reader sees it: roles,
  names and text, each element with a short id such as `e24`.
- **decide** gets back one JSON object. It must match a schema with exactly
  seven action types. If not, the model is told what was wrong and asked
  again, at most twice.
- **act** runs the action. The short id is swapped for a locator that stays
  valid (role and name, or a test id), and that is what gets saved.
- The loop ends with a *test spec*: the saved steps and one assertion. It is
  data. A fixed template turns it into a Playwright test.

## Who is trusted with what

The design question behind most decisions is: what is the worst each part
can do?

| Part | What it controls | What stops it doing harm |
|---|---|---|
| A visitor | One value: the id of a report from a fixed list | No field exists for text, a URL or code. Rate limits by IP, per day, and one run at a time. |
| The AI model | One action per turn, and the final assertion | A closed menu of seven actions, checked before anything runs. It returns ids and values, never code. It never sees flags, source code or answers. |
| A web page the agent visits | Text the model reads | The browser can reach only the shop, by its network settings. The action schema limits what the model can ask for. Worst case: one wasted run. |
| The runner | Everything written about a run | Every message is signed (HMAC), has a timestamp and a one-time id. The API refuses bad signatures, old messages and repeats. A finished run is frozen. |
| The generated test | Runs in a browser on the runner | Written by a fixed template from checked data. It runs with a minimal environment: no callback secret, no AI key. |

**The AI never decides success.** When the model says "finish", that only
hands a test to the verifier. The verdict comes from six real test runs:

| What the six runs showed | Verdict |
|---|---|
| Failed on the assertion 3 of 3 with the bug on, passed 3 of 3 with it off | `REPRODUCED` |
| The runs in one mode disagree with each other | `FLAKY` |
| Passes with the bug on, or fails on the healthy shop, or breaks before the assertion | `NOT_REPRODUCED` |
| The test runner itself broke | `ERROR` |

Of the 4,096 possible combinations of six outcomes, exactly one gives
`REPRODUCED`. A test checks all of them.

## Where state lives

The free API server sleeps after 15 minutes and can restart at any time. So
nothing important is kept in its memory.

| State | Where | Why |
|---|---|---|
| Runs, steps, screenshots, video, logs | MongoDB | The source of truth. |
| "Only one run at a time" | A unique index in MongoDB | Two requests at the same moment cannot both win. |
| Rate-limit counts | Counted from stored runs | They survive a restart. |
| Seen callback ids | MongoDB, unique index, deleted after a day | Replays are refused even after a restart. |
| "This run changed" signal for live streams | In memory | Only a speed-up. Each stream also re-reads the database on a timer. |
| Recorded runs, benchmark numbers | Static files in the web app | They load even when the API is down. |

## Folder map

```text
apps/web          the site: pages, live run view, recorded runs
apps/api          Express API: routes, models, limits, signed callbacks
apps/demo-shop    the shop under test: server with bug flags, pages, tests
packages/shared   Zod schemas and types used by all of the above
packages/agent    llm/       provider interface, Groq, Ollama, scripted stand-in
                  browser/   page snapshot, action executor, the network lock
                  graph/     the agent loop and its prompts
                  testgen/   the fixed test template
                  verifier/  runs the test, classifies outcomes, decides
                  runner/    entry points: deployed runner, local run, benchmark
                  trace/     the saved record of a run
scripts/          dependency check, run export, scripted recording
docs/             the plan, setup steps, this file, interview notes
```
