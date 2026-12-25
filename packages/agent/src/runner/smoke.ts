import { chromium } from 'playwright';
import { guardedLaunchOptions, installOriginGuard } from '../browser/originGuard.js';
import { takeScreenshot } from '../browser/screenshot.js';
import type { SendEvent } from './callback.js';
import { startSmokeServer } from './smokePage.js';

/**
 * The Stage 1 deployment check. No AI is involved.
 *
 * It proves the whole pipeline: this code runs on a GitHub runner, drives a
 * real browser, and reports back through signed callbacks.
 */
export interface SmokeOptions {
  runId: string;
  send: SendEvent;
  now?: () => Date;
}

export async function runSmoke({ runId, send, now = () => new Date() }: SmokeOptions): Promise<void> {
  await send({ type: 'stage', runId, stage: 'setup' });

  const site = await startSmokeServer(runId, now);
  // The browser can reach this one local site and nothing else.
  const browser = await chromium.launch(guardedLaunchOptions(site.origin));
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await installOriginGuard(context, site.origin);
    const page = await context.newPage();

    await send({ type: 'stage', runId, stage: 'exploring' });

    const started = Date.now();
    const response = await page.goto(`${site.origin}/`, { waitUntil: 'load' });
    if (!response?.ok()) {
      throw new Error(`The page answered with status ${String(response?.status() ?? 'none')}`);
    }
    const title = await page.title();
    const shownRunId = await page.getByTestId('run-id').innerText();
    if (shownRunId !== runId) {
      throw new Error('The page did not show this run id');
    }
    const screenshot = await takeScreenshot(page);

    await send({
      type: 'step',
      runId,
      number: 1,
      summary: 'open /',
      action: { type: 'goto', path: '/' },
      ok: true,
      reason: 'Open the test page to prove that a real browser runs on the GitHub runner.',
      observation: `The page "${title}" loaded in ${String(Date.now() - started)} ms and shows this run id.`,
      url: page.url(),
      screenshot: screenshot.toString('base64'),
    });

    await send({ type: 'result', runId, status: 'SMOKE_OK' });
  } finally {
    await browser.close();
    await site.close();
  }
}
