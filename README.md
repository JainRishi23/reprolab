# reprolab
AI agent that turns bug reports into verified, failing Playwright tests.

## Status

Stages 1 to 5 are built: deployment proof, demo shop with planted bugs,
verifier, the agent, and the full product (live timeline, verdict, generated
test, video, logs, history). The agent has been tested with a scripted
stand-in for the model. It has not yet been run with a real AI model, and the
site is not deployed yet. A button starts a GitHub Actions job, a real browser on that machine
opens a test page, and the screenshot comes back through signed callbacks.
No AI yet. The agent arrives in Stage 4.

- [docs/PLAN.md](docs/PLAN.md): stages, architecture, schemas, API routes, risks
- [docs/SETUP.md](docs/SETUP.md): how to deploy it for free

## Run it locally

Needs Node 22.12 or newer. No accounts and no secrets are needed.

```bash
npm install
npx playwright install chromium
npm run dev
```

Open <http://localhost:5173> and click **Run deployment check**. Locally, the
runner is started on your own computer instead of on GitHub.

## The demo shop

A small shop with five planted bugs, each switched on by a server-side flag.

```bash
npm run shop                                 # no bugs, http://localhost:4400
npm run shop -- --bugs=coupon-not-restored   # one bug on
```

Flags: `coupon-not-restored`, `quantity-subtotal-stale`,
`search-trailing-space`, `out-of-stock-addable`, `cart-lost-on-refresh`.

## Run the agent on one report

Needs an LLM. Create a file named `.env` in the repo root (it is ignored by
git) with:

```text
LLM_PROVIDER=groq
LLM_MODEL=openai/gpt-oss-120b
GROQ_API_KEY=your-key-here
```

Then:

```bash
npm run agent -- --bug=coupon-total
```

It prints the plan, each action and the verdict, and saves the full trace,
a screenshot per step and the generated test under `packages/agent/.runs/`.

## Check the code

```bash
npm run check
```

This runs lint, type checks and all tests. The first run downloads a MongoDB
test binary of about 880 MB.
