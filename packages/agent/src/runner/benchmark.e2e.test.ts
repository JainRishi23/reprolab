import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, inject, it } from 'vitest';
import { BenchmarkSchema } from '@reprolab/shared';
import { LlmUnavailableError, type LlmProvider } from '../llm/provider.js';
import { createScriptedProvider } from '../llm/scripted.js';
import { act, playTurns, ref, valueRef } from '../test/scriptedBrain.js';
import { expectedFor, runBenchmark } from './benchmark.js';

// The benchmark machinery, with a script in place of the model. The numbers
// it writes here go to a temporary file and are never published.

let dir: string | undefined;
afterEach(async () => {
  if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

const quantityScript = () =>
  createScriptedProvider(
    playTurns([
      (p) => act({ type: 'click', ref: ref(p, 'button "Add Blue Mug to cart"') }),
      (p) => act({ type: 'click', ref: ref(p, 'link "Cart"') }),
      (p) => act({ type: 'select', ref: ref(p, 'combobox "Quantity for Blue Mug"'), value: '3' }),
      (p) =>
        act({
          type: 'finish',
          assertion: { ref: valueRef(p, 'Subtotal'), matcher: 'toHaveText', expected: '$36.00' },
        }),
    ]),
  );

const giveUpScript = () => createScriptedProvider(playTurns([() => act({ type: 'give_up' })]));

async function setup(): Promise<{ outFile: string; tracesDir: string }> {
  dir = await mkdtemp(path.join(tmpdir(), 'reprolab-benchmark-'));
  return { outFile: path.join(dir, 'benchmark.json'), tracesDir: path.join(dir, 'traces') };
}

describe('runBenchmark', () => {
  it('knows the right answer for each report', () => {
    expect(expectedFor('coupon-total')).toBe('REPRODUCED');
    expect(expectedFor('cart-refresh')).toBe('REPRODUCED');
    expect(expectedFor('free-shipping')).toBe('NOT_REPRODUCED');
  });

  it('records what really happened in each run, right or wrong', async () => {
    const { outFile, tracesDir } = await setup();
    const lines: string[] = [];

    // A script that gives up at once: right for the false report, wrong for
    // the quantity bug. A benchmark must show both.
    const file = await runBenchmark({
      reportIds: ['quantity-subtotal', 'free-shipping'],
      trials: 1,
      provider: giveUpScript(),
      mongoUri: inject('shopMongoUri'),
      outFile,
      tracesDir,
      log: (line) => lines.push(line),
    });

    expect(file.rows.map((row) => [row.bugId, row.expected, row.trials[0]?.status])).toEqual([
      ['quantity-subtotal', 'REPRODUCED', 'NOT_REPRODUCED'],
      ['free-shipping', 'NOT_REPRODUCED', 'NOT_REPRODUCED'],
    ]);
    expect(lines.join('\n')).toMatch(/quantity-subtotal\s+NOT_REPRODUCED\s+WRONG/);
    expect(lines.join('\n')).toMatch(/free-shipping\s+NOT_REPRODUCED\s+right/);

    // The file on disk is valid and says which "model" made it.
    const saved = BenchmarkSchema.parse(JSON.parse(await readFile(outFile, 'utf8')));
    expect(saved).toMatchObject({ llmProvider: 'scripted', llmModel: 'scripted-not-an-ai' });
    expect(saved?.rows[0]?.trials[0]).toMatchObject({ actions: 2 });
    expect(saved?.rows[0]?.trials[0]?.seconds).toBeGreaterThan(0);
  });

  it('adds new runs to a file made with the same model', async () => {
    const { outFile, tracesDir } = await setup();
    const common = {
      reportIds: ['quantity-subtotal'] as const,
      trials: 1,
      mongoUri: inject('shopMongoUri'),
      outFile,
      tracesDir,
      log: () => undefined,
    };
    await runBenchmark({ ...common, provider: giveUpScript() });
    const second = await runBenchmark({ ...common, provider: quantityScript() });

    // Two runs of the same report: the first wrong, the second right.
    expect(second.rows).toHaveLength(1);
    expect(second.rows[0]?.trials.map((trial) => trial.status)).toEqual([
      'NOT_REPRODUCED',
      'REPRODUCED',
    ]);
  });

  it('starts a new file instead of mixing in results from another model', async () => {
    const { outFile, tracesDir } = await setup();
    await writeFile(
      outFile,
      JSON.stringify({
        generatedAt: '2026-01-01T00:00:00.000Z',
        llmProvider: 'groq',
        llmModel: 'some-other-model',
        rows: [
          {
            bugId: 'quantity-subtotal',
            expected: 'REPRODUCED',
            trials: [
              { status: 'REPRODUCED', actions: 5, seconds: 60, reason: 'x', at: '2026-01-01T00:00:00.000Z' },
            ],
          },
        ],
      }),
    );
    const lines: string[] = [];
    const file = await runBenchmark({
      reportIds: ['free-shipping'],
      trials: 1,
      provider: giveUpScript(),
      mongoUri: inject('shopMongoUri'),
      outFile,
      tracesDir,
      log: (line) => lines.push(line),
    });
    expect(file.llmModel).toBe('scripted-not-an-ai');
    expect(file.rows.map((row) => row.bugId)).toEqual(['free-shipping']);
    expect(lines.join('\n')).toContain('Starting a new one');
  });

  it('stops when the model becomes unavailable, and keeps what it has', async () => {
    const { outFile, tracesDir } = await setup();
    const down: LlmProvider = {
      name: 'groq',
      model: 'test-model',
      complete: () =>
        Promise.reject(
          new LlmUnavailableError('The AI model is rate limited for longer than this run can wait.'),
        ),
    };
    const lines: string[] = [];
    const file = await runBenchmark({
      reportIds: ['quantity-subtotal', 'free-shipping', 'cart-refresh'],
      trials: 2,
      provider: down,
      mongoUri: inject('shopMongoUri'),
      outFile,
      tracesDir,
      log: (line) => lines.push(line),
    });

    // One run was tried and recorded as an error. The other five were not run.
    expect(file.rows).toHaveLength(1);
    expect(file.rows[0]?.trials).toHaveLength(1);
    expect(file.rows[0]?.trials[0]).toMatchObject({ status: 'ERROR' });
    expect(lines.join('\n')).toContain('Stopping:');
  });
});
