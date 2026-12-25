import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, inject, it } from 'vitest';
import {
  ArtifactUploadSchema,
  NetworkEntrySchema,
  RunnerEventSchema,
  type ArtifactUpload,
  type RunnerEvent,
} from '@reprolab/shared';
import { z } from 'zod';
import { createScriptedProvider } from '../llm/scripted.js';
import { act, playTurns, ref, valueRef } from '../test/scriptedBrain.js';
import type { CallbackClient } from './callback.js';
import { fitJson, runReport } from './report.js';

// The runner's report path with a capturing client in place of the API.
// The "model" is a script, NOT an AI.

const runId = 'd'.repeat(24);
let workDir: string | undefined;

afterEach(async () => {
  if (workDir !== undefined) await rm(workDir, { recursive: true, force: true });
  workDir = undefined;
});

function capture(): CallbackClient & { events: RunnerEvent[]; artifacts: ArtifactUpload[] } {
  const events: RunnerEvent[] = [];
  const artifacts: ArtifactUpload[] = [];
  return {
    events,
    artifacts,
    // Everything is checked with the same schemas the API uses.
    send: (event) => {
      events.push(RunnerEventSchema.parse(event));
      return Promise.resolve();
    },
    sendArtifact: (upload) => {
      artifacts.push(ArtifactUploadSchema.parse(upload));
      return Promise.resolve();
    },
  };
}

describe('runReport: what the runner sends for a bug report', () => {
  it('sends stages, the plan, every step with a screenshot, the video and logs, then the verdict', async () => {
    workDir = await mkdtemp(path.join(tmpdir(), 'reprolab-report-'));
    const client = capture();
    const provider = createScriptedProvider(
      playTurns([
        (p) => act({ type: 'click', ref: ref(p, 'button "Add Blue Mug to cart"') }, 'Add one item.'),
        (p) => act({ type: 'click', ref: ref(p, 'link "Cart"') }),
        (p) => act({ type: 'select', ref: ref(p, 'combobox "Quantity for Blue Mug"'), value: '3' }),
        (p) =>
          act({
            type: 'finish',
            assertion: { ref: valueRef(p, 'Subtotal'), matcher: 'toHaveText', expected: '$36.00' },
          }),
      ]),
    );

    const result = await runReport({
      runId,
      reportId: 'quantity-subtotal',
      client,
      provider,
      mongoUri: inject('shopMongoUri'),
      workDir,
      log: () => undefined,
    });
    expect(result.status).toBe('REPRODUCED');

    // Events arrive in the order things happened.
    expect(client.events.map((event) => event.type)).toEqual([
      'stage',
      'plan',
      'stage',
      'step',
      'step',
      'step',
      'step',
      'step',
      'stage',
      'result',
    ]);
    const stages = client.events.flatMap((e) => (e.type === 'stage' ? [e.stage] : []));
    expect(stages).toEqual(['planning', 'exploring', 'verifying']);

    // The plan says which model made the run. Here: a script, and it says so.
    const plan = client.events.find((e) => e.type === 'plan');
    expect(plan).toMatchObject({ llmProvider: 'scripted', llmModel: 'scripted-not-an-ai' });

    // Steps carry a stable action, the reason, and a JPEG.
    const steps = client.events.flatMap((e) => (e.type === 'step' ? [e] : []));
    expect(steps.map((s) => s.number)).toEqual([1, 2, 3, 4, 5]);
    expect(steps[1]).toMatchObject({
      summary: 'click button "Add Blue Mug to cart"',
      ok: true,
      reason: 'Add one item.',
      url: '/',
      action: { type: 'click', target: { by: 'role', role: 'button', name: 'Add Blue Mug to cart' } },
    });
    expect(steps[3]?.url).toBe('/cart');
    for (const step of steps) {
      const jpeg = Buffer.from(step.screenshot ?? '', 'base64');
      expect(jpeg.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    }

    // The verdict carries the verifier's raw outcomes and the test file.
    const verdict = client.events.at(-1);
    expect(verdict).toMatchObject({
      type: 'result',
      status: 'REPRODUCED',
      bugOn: ['assertion_fail', 'assertion_fail', 'assertion_fail'],
      bugOff: ['pass', 'pass', 'pass'],
    });
    if (verdict?.type === 'result') {
      expect(verdict.testCode).toContain("from '@playwright/test'");
      expect(verdict.failureReason).toContain('3 of 3');
    }

    // Three files: a real WebM video, and two logs.
    expect(client.artifacts.map((a) => a.artifactType)).toEqual([
      'video',
      'console_log',
      'network_log',
    ]);
    const video = Buffer.from(client.artifacts[0]?.data ?? '', 'base64');
    expect(video.subarray(0, 4)).toEqual(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    expect(video.byteLength).toBeGreaterThan(5000);

    const network = z
      .array(NetworkEntrySchema)
      .parse(JSON.parse(Buffer.from(client.artifacts[2]?.data ?? '', 'base64').toString('utf8')));
    expect(network).toContainEqual({ method: 'POST', path: '/api/cart/items', status: 201 });
    expect(network).toContainEqual({
      method: 'PATCH',
      path: '/api/cart/items/blue-mug',
      status: 200,
    });
    // Only API calls are logged, not scripts or styles.
    expect(network.every((entry) => entry.path.startsWith('/api/'))).toBe(true);

    // The files were sent before the verdict, because a finished run is frozen.
    expect(client.events.at(-1)?.type).toBe('result');
  });

  it('still sends a verdict when the agent gives up, with no test and no outcomes', async () => {
    workDir = await mkdtemp(path.join(tmpdir(), 'reprolab-report-'));
    const client = capture();
    const provider = createScriptedProvider(
      playTurns([() => act({ type: 'give_up' }, 'The shop works as described.')]),
    );
    await runReport({
      runId,
      reportId: 'free-shipping',
      client,
      provider,
      mongoUri: inject('shopMongoUri'),
      workDir,
      log: () => undefined,
    });

    const verdict = client.events.at(-1);
    expect(verdict).toMatchObject({ type: 'result', status: 'NOT_REPRODUCED' });
    expect(verdict).not.toHaveProperty('bugOn');
    expect(verdict).not.toHaveProperty('testCode');
    expect(client.events.map((e) => e.type)).not.toContain('verifying');
  });

  it('a failed file upload does not fail the run', async () => {
    workDir = await mkdtemp(path.join(tmpdir(), 'reprolab-report-'));
    const client = capture();
    client.sendArtifact = () => Promise.reject(new Error('API said 413'));
    const lines: string[] = [];
    const result = await runReport({
      runId,
      reportId: 'free-shipping',
      client,
      provider: createScriptedProvider(playTurns([() => act({ type: 'give_up' })])),
      mongoUri: inject('shopMongoUri'),
      workDir,
      log: (line) => lines.push(line),
    });
    expect(result.status).toBe('NOT_REPRODUCED');
    expect(lines.join('\n')).toContain('Could not upload video');
    expect(client.events.at(-1)?.type).toBe('result');
  });
});

describe('fitJson', () => {
  it('keeps a small list whole', () => {
    expect(JSON.parse(fitJson([1, 2, 3], 100).toString())).toEqual([1, 2, 3]);
  });

  it('drops entries from the end until the list fits', () => {
    const entries = Array.from({ length: 1000 }, (_, i) => ({ text: `entry ${String(i)}` }));
    const data = fitJson(entries, 2000);
    expect(data.byteLength).toBeLessThanOrEqual(2000);
    const kept = JSON.parse(data.toString()) as { text: string }[];
    expect(kept.length).toBeGreaterThan(0);
    expect(kept[0]).toEqual({ text: 'entry 0' });
  });
});
