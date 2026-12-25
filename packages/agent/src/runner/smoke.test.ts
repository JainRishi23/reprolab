import { describe, expect, it } from 'vitest';
import { MAX_SCREENSHOT_BYTES, RunnerEventSchema, type RunnerEvent } from '@reprolab/shared';
import { runSmoke } from './smoke.js';
import { renderSmokePage } from './smokePage.js';

const runId = 'f'.repeat(24);

// These tests launch a real Chromium. Run `npx playwright install chromium` once.
describe('runSmoke (real browser)', () => {
  it('opens the page and reports stage, step with screenshot, and result, in order', async () => {
    const events: RunnerEvent[] = [];
    await runSmoke({
      runId,
      send: (event) => {
        events.push(RunnerEventSchema.parse(event));
        return Promise.resolve();
      },
    });

    expect(events.map((e) => e.type)).toEqual(['stage', 'stage', 'step', 'result']);
    expect(events[0]).toMatchObject({ type: 'stage', stage: 'setup' });
    expect(events[1]).toMatchObject({ type: 'stage', stage: 'exploring' });
    expect(events[3]).toEqual({ type: 'result', runId, status: 'SMOKE_OK' });

    const step = events[2];
    if (step?.type !== 'step') throw new Error('expected a step event');
    expect(step).toMatchObject({ number: 1, action: { type: 'goto', path: '/' } });
    expect(step.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    expect(step.observation).toContain('ReproLab deployment check');

    // The screenshot is a real JPEG and fits the size limit.
    const image = Buffer.from(step.screenshot ?? '', 'base64');
    expect(image.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expect(image.byteLength).toBeGreaterThan(1000);
    expect(image.byteLength).toBeLessThanOrEqual(MAX_SCREENSHOT_BYTES);
  });

  it('lets a callback failure surface instead of pretending the run worked', async () => {
    const failing = runSmoke({
      runId,
      send: (event) =>
        event.type === 'step' ? Promise.reject(new Error('API is down')) : Promise.resolve(),
    });
    await expect(failing).rejects.toThrow('API is down');
  });
});

describe('renderSmokePage', () => {
  it('shows the run id and time', () => {
    const html = renderSmokePage(runId, new Date('2026-12-24T10:00:00.000Z'));
    expect(html).toContain(runId);
    expect(html).toContain('2026-12-24T10:00:00.000Z');
  });

  it('escapes its input, so nothing can inject HTML into the page', () => {
    const html = renderSmokePage('<script>alert(1)</script>', new Date(0));
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
