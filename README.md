# reprolab
AI agent that turns bug reports into verified, failing Playwright tests.

## Status

Stage 1 of 6: deployment proof. A button starts a GitHub Actions job, a real
browser on that machine opens a test page, and the screenshot comes back
through signed callbacks. No AI yet. The agent arrives in Stage 4.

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

## Check the code

```bash
npm run check
```

This runs lint, type checks and all tests. The first run downloads a MongoDB
test binary of about 880 MB.
