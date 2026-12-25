import { describe, expect, inject, it } from 'vitest';
import { findBug } from '@reprolab/shared';
import { LlmUnavailableError, type LlmProvider } from '../llm/provider.js';
import { createScriptedProvider } from '../llm/scripted.js';
import { act, playTurns, ref, valueRef } from '../test/scriptedBrain.js';
import { createMemoryTrace } from '../trace/trace.js';
import { FLAG_FOR_REPORT } from './bugs.js';
import { reproduce } from './reproduce.js';

// One whole run: explore, then verify. The "model" is a script, NOT an AI.

describe('reproduce: a whole run for one report', () => {
  it('quantity report: the scripted tester finds it and the verifier confirms REPRODUCED', async () => {
    const stages: string[] = [];
    const provider = createScriptedProvider(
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
    const trace = createMemoryTrace();

    const result = await reproduce({
      reportId: 'quantity-subtotal',
      provider,
      mongoUri: inject('shopMongoUri'),
      trace,
      onStage: (stage) => {
        stages.push(stage);
      },
    });

    expect(result.reason).toContain('3 of 3');
    expect(result.status).toBe('REPRODUCED');
    expect(result.bugOn).toEqual(['assertion_fail', 'assertion_fail', 'assertion_fail']);
    expect(result.bugOff).toEqual(['pass', 'pass', 'pass']);
    expect(result.testCode).toContain('.selectOption("3")');
    expect(result.testCode).toContain('toHaveText("$36.00")');
    expect(result.actionCount).toBe(5);
    expect(stages).toEqual(['planning', 'exploring', 'verifying']);
    // Honest labelling: the result records what produced it.
    expect(result.llm).toEqual({ provider: 'scripted', model: 'scripted-not-an-ai' });
    expect(trace.entries.some((entry) => entry.kind === 'verdict')).toBe(true);
  });

  it('gives the agent the report text and never the flag', async () => {
    const provider = createScriptedProvider(playTurns([() => act({ type: 'give_up' })]));
    await reproduce({
      reportId: 'quantity-subtotal',
      provider,
      mongoUri: inject('shopMongoUri'),
      trace: createMemoryTrace(),
    });
    const prompts = provider.calls.map((call) => call.system + call.user).join('\n');
    expect(prompts).toContain(findBug('quantity-subtotal').reportText);
    expect(prompts).not.toContain('quantity-subtotal-stale');
    expect(prompts).not.toContain('quantity-subtotal');
  });

  it('an agent that gives up is NOT_REPRODUCED, and nothing is verified', async () => {
    const provider = createScriptedProvider(
      playTurns([() => act({ type: 'give_up' }, 'I could not find the problem.')]),
    );
    const stages: string[] = [];
    const result = await reproduce({
      reportId: 'coupon-total',
      provider,
      mongoUri: inject('shopMongoUri'),
      trace: createMemoryTrace(),
      onStage: (stage) => {
        stages.push(stage);
      },
    });
    expect(result.status).toBe('NOT_REPRODUCED');
    expect(result.reason).toContain('I could not find the problem.');
    expect(result.testCode).toBeNull();
    expect(stages).not.toContain('verifying');
  });

  it('an agent that claims success with a bad test is still NOT_REPRODUCED', async () => {
    // It "finishes" at once, with an assertion that is false on every shop.
    // Saying finish means nothing. The test runs decide.
    const provider = createScriptedProvider(
      playTurns([
        (p) =>
          act({
            type: 'finish',
            assertion: {
              ref: ref(p, 'status "Items in cart"'),
              matcher: 'toHaveText',
              expected: '7',
            },
          }),
      ]),
    );
    const result = await reproduce({
      reportId: 'coupon-total',
      provider,
      mongoUri: inject('shopMongoUri'),
      trace: createMemoryTrace(),
    });
    expect(result.bugOn).toEqual(['assertion_fail', 'assertion_fail', 'assertion_fail']);
    expect(result.bugOff).toEqual(['assertion_fail', 'assertion_fail', 'assertion_fail']);
    expect(result.status).toBe('NOT_REPRODUCED');
    expect(result.reason).toContain('also fails on the healthy shop');
  });

  it('a model that cannot be reached ends the run as ERROR', async () => {
    const down: LlmProvider = {
      name: 'groq',
      model: 'test-model',
      complete: () => Promise.reject(new LlmUnavailableError('The AI model is rate limited.')),
    };
    const result = await reproduce({
      reportId: 'coupon-total',
      provider: down,
      mongoUri: inject('shopMongoUri'),
      trace: createMemoryTrace(),
    });
    expect(result).toMatchObject({
      status: 'ERROR',
      reason: 'The AI model is rate limited.',
      testCode: null,
    });
  });

  it('a model that keeps writing nonsense ends the run as ERROR', async () => {
    const provider = createScriptedProvider(() => 'I am not JSON');
    const result = await reproduce({
      reportId: 'coupon-total',
      provider,
      mongoUri: inject('shopMongoUri'),
      trace: createMemoryTrace(),
    });
    expect(result.status).toBe('ERROR');
    expect(result.reason).toContain('invalid answer 3 times');
  });
});

describe('the answer key', () => {
  it('maps five reports to five different flags and one report to no flag', () => {
    const flags = Object.values(FLAG_FOR_REPORT);
    expect(flags).toHaveLength(6);
    expect(flags.filter((flag) => flag === null)).toHaveLength(1);
    expect(new Set(flags.filter((flag) => flag !== null)).size).toBe(5);
    expect(FLAG_FOR_REPORT['free-shipping']).toBeNull();
  });
});
