# reprolab
AI agent that turns bug reports into verified, failing Playwright tests.

**Live site: <https://reprolab-six.vercel.app>**. No sign-up. The fastest
look is [a recorded run](https://reprolab-six.vercel.app/recorded/coupon-total-2026-12-25-a2c300),
which loads at once even when the free server is asleep.

[![A run page. The verdict "Reproduced" sits next to a grid of six test runs: three failed with the bug switched on, three passed with it off.](docs/images/run-page.png)](https://reprolab-six.vercel.app/recorded/coupon-total-2026-12-25-a2c300)

You give it a plain-English bug report, such as "Checkout total is wrong
after I remove a coupon." An AI agent uses a web shop like a real visitor,
one action at a time, until it sees the bug. It then hands over a Playwright
test.

**The AI is never trusted to say it found the bug.** The test is run 3 times
with the bug switched on and 3 times with it off. It counts as reproduced
only if it fails all 3 times with the bug and passes all 3 times without it.
That is the grid of six marks in the picture: three crosses, then three ticks.

## Where it stands

Measured, not estimated. Last updated 2026-12-25.

| | |
|---|---|
| Live | Yes: site on Vercel, API on Render, runs on GitHub Actions. Free tiers only. |
| Tests | 634 automated tests. CI runs them on every push, and the latest run passed. |
| With a real AI model | First benchmark round: **3 of 6 right** (one run of each report, `groq / openai/gpt-oss-120b`). Two bugs reproduced, the false report rejected, two bugs missed, one error. Six runs are too few to call a rate. |
| What that round showed | In three runs the AI handed over a wrong test. The six real test runs rejected all three. The checking works. The agent is the part that needs tuning. |
| Scope | One small demo shop with six fixed bug reports, on purpose. It is a working prototype, not a tool you can point at any website. See [Limits](#limits). |

The full table of results is on the site's
[Benchmark page](https://reprolab-six.vercel.app/benchmark) and in
[docs/PLAN.md](docs/PLAN.md), Part H.

## How it works

```mermaid
flowchart LR
  V["Visitor"] --> W["Web site<br/>Vercel"]
  W -- "bugId only" --> A["API<br/>Render"]
  A -- "runId, bugId" --> G["GitHub Actions job"]
  subgraph G2["On the job's machine"]
    S["Demo shop<br/>bug switched on"]
    AG["Agent<br/>one action at a time"]
    VF["Verifier<br/>3x bug on, 3x bug off"]
  end
  G --> G2
  AG --> S
  AG <--> L["AI model"]
  AG -- "steps + 1 assertion" --> VF
  G2 -- "signed callbacks" --> A
  A <--> DB[("MongoDB")]
  A -- "live updates" --> W
```

1. The visitor picks one of six fixed reports. Nothing else can be sent.
2. The API checks rate limits and starts a GitHub Actions job.
3. The job starts a fresh demo shop with that bug switched on.
4. The agent reads the page as an accessibility tree, asks the model for
   ONE action, checks it against a schema, runs it, and repeats. At most 20
   actions.
5. Each step and screenshot goes back to the API as a signed message.
6. The agent hands over its steps and one assertion as data. A fixed
   template writes the Playwright test. The model never writes code.
7. The verifier runs that test 6 times and applies fixed rules.

More detail, with diagrams: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## What keeps it safe and honest

- **The AI never decides success.** `REPRODUCED` needs the test to fail on its
  assertion 3 of 3 times with the bug on and pass 3 of 3 times with it off.
  A missing element, a timeout or a crash never counts.
- **Visitors can only pick from a list.** No URLs, repos, code or free text.
- **A closed menu of actions.** `goto`, `click`, `fill`, `select`, `press`,
  `finish`, `give_up`. Anything else is rejected before it runs.
- **The browser cannot leave the shop.** Enforced in two layers, the second
  in the browser's own network settings.
- **The agent is not told the answer.** It gets the report and what the page
  shows. It never sees the shop's code or which setting plants the bug.
- **Callbacks are signed.** HMAC with a timestamp and a one-time id. Old or
  repeated messages are refused.
- **Nothing is faked.** Every result records which model produced it.
  Recorded runs are labelled "Recorded".

## Real numbers

Measured on 2026-12-25 on the author's computer.

| What | Number |
|---|---|
| Automated tests | 634 passing, in 38 test files |
| Verifier check: all combinations of six test outcomes | 4,096 checked, exactly 1 gives `REPRODUCED` |
| Bug flags proven on and off | 5 bugs and 1 false report, at the API level (36 runs) and in a real browser |
| One full local run, scripted model: explore, record, verify | 32 seconds |
| Runs with a real AI model | 7: one on the live site and six in the first benchmark round |
| Right answers in the benchmark round | 3 of 6. Too few runs to call a rate. |
| Time for one real AI run | 51 to 101 seconds and 5 to 11 actions, for the six that finished. One ended in an error after 40 seconds. |

Problems the tests and rehearsals found while building this, all fixed:

- Blocking requests in the browser missed server redirects to another site.
  A second, network-level lock was added.
- Two fast clicks in the demo shop lost a cart update and returned a server
  error. Cart changes from one visitor now wait in line.
- The demo shop used packages it had never declared. It worked locally and
  would have failed on the first real GitHub run. A check now fails the
  build if any import is undeclared.

## Try it on your computer

Needs Node 22.12 or newer. No accounts are needed for anything in this
section.

```bash
npm install
npx playwright install chromium
npm run dev
```

Open <http://localhost:5173>. "Run deployment check" works with no AI.
"Watch a recorded run" works with no server at all.

### The demo shop

A small shop with five planted bugs, each switched on by a server-side flag.

```bash
npm run shop                                 # no bugs, http://localhost:4400
npm run shop -- --bugs=coupon-not-restored   # one bug on
```

Flags: `coupon-not-restored`, `quantity-subtotal-stale`,
`search-trailing-space`, `out-of-stock-addable`, `cart-lost-on-refresh`.

### Run the agent with a real AI model

Create a file named `.env` in the repo root (git ignores it):

```text
LLM_PROVIDER=groq
LLM_MODEL=openai/gpt-oss-120b
GROQ_API_KEY=your-key-here
```

Then:

```bash
npm run agent -- --bug=coupon-total
```

It prints the plan, each action and the verdict, and saves the full trace, a
screenshot per step and the generated test under `packages/agent/.runs/`.

Reports: `coupon-total`, `quantity-subtotal`, `search-space`,
`out-of-stock-add`, `cart-refresh`, `free-shipping` (the false one).

### Measure it

```bash
npm run benchmark                 # one run of each report
npm run benchmark -- --trials=3   # three of each
```

Results go to `apps/web/public/benchmark.json` and show on the Benchmark
page. The free AI budget allows about two runs a day, so runs are added to
the file each time and the benchmark builds up over several days.

### Record a real run for the site

```bash
npm run export-run -- --api=<API address> --run=<run id>
```

This saves a finished run as static files under
`apps/web/public/recorded/`. Commit the folder to publish it.

## Check the code

```bash
npm run check
```

This runs the declared-imports check, lint, type checks and all tests. It
takes about four minutes, because the verifier tests run real browsers. The
first run downloads a MongoDB test binary of about 880 MB.

## Project layout

```text
apps/web          the site
apps/api          the API
apps/demo-shop    the shop under test, with the planted bugs
packages/shared   schemas and types shared by everything
packages/agent    the agent, the test template, the verifier, the runner
scripts/          small tools
docs/             plan, setup, architecture, demo script, interview notes
```

## Limits

Everything runs on free tiers, on purpose.

- The AI budget allows about two full runs a day.
- The API sleeps after 15 quiet minutes and takes about a minute to wake.
- A live run takes several minutes.
- Run data is deleted after 7 days, and only the newest 40 runs are kept.
- The agent has only been pointed at one small demo shop. Visitors cannot
  give it another address. An AI-driven browser that anyone can aim at any
  site would be unsafe, and the verdict needs a version of the app with the
  bug and one without it, which a live site does not have.

## Documents

- [docs/PLAN.md](docs/PLAN.md): the plan, and what was built in each stage
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): diagrams and design reasons
- [docs/DESIGN.md](docs/DESIGN.md): how the site looks and why, with the colour and type rules
- [docs/SETUP.md](docs/SETUP.md): click-by-click deployment
- [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md): a five-minute demo
- [docs/INTERVIEW.md](docs/INTERVIEW.md): questions and answers per stage
