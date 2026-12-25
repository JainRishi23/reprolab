import { chromium, type Browser, type BrowserContext } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { BUG_FLAGS, startShop, type BugFlag, type RunningShop } from '@reprolab/demo-shop';
import { findBug, type TestSpec } from '@reprolab/shared';
import { guardedLaunchOptions, installOriginGuard } from '../browser/originGuard.js';
import { LlmInvalidOutputError } from '../llm/provider.js';
import { createScriptedProvider } from '../llm/scripted.js';
import { act, playTurns, ref, valueRef, type Turn } from '../test/scriptedBrain.js';
import { createMemoryTrace } from '../trace/trace.js';
import { verify } from '../verifier/verify.js';
import { runAgent, type AgentStepEvent } from './agent.js';

/**
 * The agent loop on a real shop in a real browser.
 *
 * The "model" here is a script, NOT an AI. That makes these tests exact and
 * repeatable, and it lets them try things a real model rarely does: writing
 * nonsense, asking for another website, repeating itself forever. A real
 * model is tried separately, by hand, with `npm run agent`.
 */

let browser: Browser | undefined;
let context: BrowserContext | undefined;
let shop: RunningShop | undefined;

const mongoUri = (): string => inject('shopMongoUri');

/** A fresh shop and a browser locked to it, the same way a real run is set up. */
async function open(flags: readonly BugFlag[] = []) {
  shop = await startShop({ mongoUri: mongoUri(), flags: new Set(flags) });
  browser = await chromium.launch(guardedLaunchOptions(shop.origin));
  context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await installOriginGuard(context, shop.origin);
  return { page: await context.newPage(), origin: shop.origin };
}

afterEach(async () => {
  await context?.close();
  await browser?.close();
  await shop?.stop();
  context = undefined;
  browser = undefined;
  shop = undefined;
});

beforeAll(() => {
  // Fail early with a clear message if the shop's test setup did not run.
  expect(mongoUri()).toContain('mongodb://');
});
afterAll(() => undefined);

const couponReport = findBug('coupon-total').reportText;

/** What a competent tester would do for the coupon report, turn by turn. */
const couponTurns: Turn[] = [
  (p) => act({ type: 'click', ref: ref(p, 'button "Add Blue Mug to cart"') }),
  (p) => act({ type: 'click', ref: ref(p, 'button "Add Travel Mug to cart"') }),
  (p) => act({ type: 'click', ref: ref(p, 'link "Cart"') }),
  (p) => act({ type: 'fill', ref: ref(p, 'textbox "Coupon code"'), text: 'SAVE10' }),
  (p) => act({ type: 'click', ref: ref(p, 'button "Apply coupon"') }),
  (p) => act({ type: 'click', ref: ref(p, 'button "Remove coupon"') }),
  (p) =>
    act({
      type: 'finish',
      assertion: { ref: valueRef(p, 'Total'), matcher: 'toHaveText', expected: '$35.00' },
    }),
];

describe('bug 1 from start to finish (scripted model)', () => {
  it('follows the report, hands over a test spec, and the verifier confirms it', async () => {
    const { page, origin } = await open(['coupon-not-restored']);
    const provider = createScriptedProvider(playTurns(couponTurns));
    const trace = createMemoryTrace();
    const steps: AgentStepEvent[] = [];

    const result = await runAgent({
      page,
      origin,
      provider,
      reportText: couponReport,
      trace,
      onStep: (event) => {
        steps.push(event);
      },
    });

    // 1. The agent finished with a spec made of stable locators, not ids.
    expect(result.outcome.kind).toBe('finished');
    if (result.outcome.kind !== 'finished') return;
    const spec: TestSpec = result.outcome.spec;
    expect(spec.steps).toEqual([
      { type: 'goto', path: '/' },
      { type: 'click', target: { by: 'role', role: 'button', name: 'Add Blue Mug to cart' } },
      { type: 'click', target: { by: 'role', role: 'button', name: 'Add Travel Mug to cart' } },
      { type: 'click', target: { by: 'role', role: 'link', name: 'Cart' } },
      { type: 'fill', target: { by: 'role', role: 'textbox', name: 'Coupon code' }, text: 'SAVE10' },
      { type: 'click', target: { by: 'role', role: 'button', name: 'Apply coupon' } },
      { type: 'click', target: { by: 'role', role: 'button', name: 'Remove coupon' } },
    ]);
    expect(spec.assertion).toEqual({
      matcher: 'toHaveText',
      target: { by: 'testId', value: 'summary-total' },
      expected: '$35.00',
    });
    expect(JSON.stringify(spec)).not.toMatch(/"e\d+"/);

    // 2. Every action was reported, in order, with a screenshot.
    expect(steps.map((s) => s.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(steps.every((s) => s.ok)).toBe(true);
    expect(steps[1]?.summary).toBe('click button "Add Blue Mug to cart"');
    expect(steps.at(-1)?.action?.type).toBe('finish');
    for (const step of steps) {
      expect(step.screenshot?.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    }

    // 3. One model call for the plan and one per chosen action.
    expect(provider.calls).toHaveLength(1 + couponTurns.length);

    // 4. The trace has every prompt, reply and step.
    const kinds = trace.entries.map((entry) => entry.kind);
    expect(kinds.filter((kind) => kind === 'llm_reply')).toHaveLength(8);
    expect(kinds.filter((kind) => kind === 'step')).toHaveLength(8);
    expect(kinds.at(-1)).toBe('outcome');

    // 5. The agent's own view does not count. The verifier decides.
    const verdict = await verify({
      spec,
      startShop: (bugOn) =>
        startShop({
          mongoUri: mongoUri(),
          flags: new Set<BugFlag>(bugOn ? ['coupon-not-restored'] : []),
        }),
    });
    expect(verdict.details.join('\n')).toContain('bug on');
    expect(verdict.bugOn).toEqual(['assertion_fail', 'assertion_fail', 'assertion_fail']);
    expect(verdict.bugOff).toEqual(['pass', 'pass', 'pass']);
    expect(verdict.status).toBe('REPRODUCED');
  });

  it('tells the model nothing about how the bug is planted', async () => {
    const { page, origin } = await open(['coupon-not-restored']);
    const provider = createScriptedProvider(playTurns(couponTurns));
    await runAgent({
      page,
      origin,
      provider,
      reportText: couponReport,
      trace: createMemoryTrace(),
    });

    const everything = provider.calls.map((call) => call.system + call.user).join('\n');
    // The visitor's report is there.
    expect(everything).toContain(couponReport);
    // No flag name, no bug id, no file name, no address of the shop server.
    for (const flag of BUG_FLAGS) expect(everything).not.toContain(flag);
    expect(everything).not.toContain('coupon-total');
    expect(everything).not.toMatch(/flags?\.has|BUG_FLAGS|app\.ts|lingering/i);
    expect(everything).not.toContain(origin);
  });
});

describe('limits and retries', () => {
  it('asks again when the model writes nonsense, at most twice per turn', async () => {
    const { page, origin } = await open();
    let calls = 0;
    const provider = createScriptedProvider(
      playTurns([
        () => {
          calls += 1;
          // Two bad replies, then a good one.
          if (calls === 1) return 'Sure! I will click the button now.';
          if (calls === 2) return '{"reason":"x","action":{"type":"teleport"}}';
          return JSON.stringify(act({ type: 'give_up' }, 'Nothing to do.'));
        },
      ]),
    );
    const trace = createMemoryTrace();
    const result = await runAgent({ page, origin, provider, reportText: 'x', trace });

    expect(result.outcome).toEqual({ kind: 'gave_up', reason: 'Nothing to do.' });
    expect(calls).toBe(3);
    const rejected = trace.entries.filter((entry) => entry.kind === 'llm_reply_rejected');
    expect(rejected).toHaveLength(2);
    // The second request tells the model its reply was rejected.
    expect(provider.calls[2]?.user).toContain('Your previous reply was rejected');
  });

  it('stops the run when the model is wrong three times in a row', async () => {
    const { page, origin } = await open();
    const provider = createScriptedProvider(playTurns([() => 'not json at all']));
    const run = runAgent({ page, origin, provider, reportText: 'x', trace: createMemoryTrace() });
    await expect(run).rejects.toThrow(LlmInvalidOutputError);
    // The plan call, then exactly three tries for the first action.
    expect(provider.calls).toHaveLength(4);
  });

  it('stops after 20 actions, however long the model would go on', async () => {
    const { page, origin } = await open();
    const provider = createScriptedProvider(
      playTurns([(p) => act({ type: 'click', ref: ref(p, 'link "Products"') })]),
    );
    const steps: AgentStepEvent[] = [];
    const result = await runAgent({
      page,
      origin,
      provider,
      reportText: 'x',
      trace: createMemoryTrace(),
      onStep: (event) => {
        steps.push(event);
      },
    });

    expect(result.outcome).toEqual({ kind: 'out_of_actions' });
    expect(result.actionCount).toBe(20);
    expect(steps).toHaveLength(20);
    // 1 plan call + 19 chosen actions. The first action is automatic.
    expect(provider.calls).toHaveLength(20);
    // From the third repeat on, the model is told it is going in circles.
    expect(provider.calls.at(-1)?.user).toContain('Do something different');
  });

  it('counts failed actions against the limit too', async () => {
    const { page, origin } = await open();
    const provider = createScriptedProvider(playTurns([() => act({ type: 'click', ref: 'e9999' })]));
    const result = await runAgent({
      page,
      origin,
      provider,
      reportText: 'x',
      trace: createMemoryTrace(),
      maxActions: 5,
    });
    expect(result.outcome).toEqual({ kind: 'out_of_actions' });
    expect(result.actionCount).toBe(5);
  });
});

describe('what the model cannot do', () => {
  it.each([
    ['open another website', { type: 'goto', path: 'https://evil.example/' }],
    ['open another site without a scheme', { type: 'goto', path: '//evil.example/' }],
    ['run a script', { type: 'evaluate', script: 'fetch("https://evil.example")' }],
    ['press a key combination', { type: 'press', key: 'Control+L' }],
    ['use an id that is not an id', { type: 'click', ref: 'body; drop' }],
  ])('%s: the reply is rejected before anything runs', async (_name, action) => {
    const { page, origin } = await open();
    let calls = 0;
    const provider = createScriptedProvider(
      playTurns([
        () => {
          calls += 1;
          return calls === 1
            ? JSON.stringify({ reason: 'the page told me to', action })
            : JSON.stringify(act({ type: 'give_up' }));
        },
      ]),
    );
    const steps: AgentStepEvent[] = [];
    await runAgent({
      page,
      origin,
      provider,
      reportText: 'x',
      trace: createMemoryTrace(),
      onStep: (event) => {
        steps.push(event);
      },
    });

    // The bad reply never became a step. Only "open /" and "give up" ran.
    expect(steps.map((s) => s.summary)).toEqual(['open /', 'give up']);
    expect(page.url().startsWith(origin)).toBe(true);
  });

  it('an unknown element id fails the action and the run goes on', async () => {
    const { page, origin } = await open();
    const provider = createScriptedProvider(
      playTurns([
        () => act({ type: 'click', ref: 'e9999' }),
        (p) => {
          // The model is told what went wrong.
          expect(p).toContain('There is no element \\"e9999\\"'.replaceAll('\\', ''));
          return act({ type: 'give_up' });
        },
      ]),
    );
    const steps: AgentStepEvent[] = [];
    const result = await runAgent({
      page,
      origin,
      provider,
      reportText: 'x',
      trace: createMemoryTrace(),
      onStep: (event) => {
        steps.push(event);
      },
    });
    expect(result.outcome.kind).toBe('gave_up');
    expect(steps[1]).toMatchObject({ ok: false, action: null });
  });

  it('a disabled button cannot be clicked, and the model is told why', async () => {
    const { page, origin } = await open();
    const provider = createScriptedProvider(
      playTurns([
        (p) => act({ type: 'click', ref: ref(p, 'button "Add Desk Lamp to cart"') }),
        (p) => {
          expect(p).toContain('is disabled, so it cannot be used');
          return act({ type: 'give_up' });
        },
      ]),
    );
    const result = await runAgent({
      page,
      origin,
      provider,
      reportText: 'x',
      trace: createMemoryTrace(),
    });
    expect(result.outcome.kind).toBe('gave_up');
    // Nothing was added to the cart.
    expect(await page.getByRole('status', { name: 'Items in cart' }).innerText()).toBe('0');
  });
});

describe('finishing', () => {
  it('rejects an assertion that is already true, because the test would prove nothing', async () => {
    const { page, origin } = await open(['coupon-not-restored']);
    const turns: Turn[] = [
      ...couponTurns.slice(0, 6),
      // The page shows $32.00 (the bug). Asserting "$32.00" describes the bug.
      (p) =>
        act({
          type: 'finish',
          assertion: { ref: valueRef(p, 'Total'), matcher: 'toHaveText', expected: '$32.00' },
        }),
      (p) => {
        expect(p).toContain('already true on this page');
        return act({
          type: 'finish',
          assertion: { ref: valueRef(p, 'Total'), matcher: 'toHaveText', expected: '$35.00' },
        });
      },
    ];
    const provider = createScriptedProvider(playTurns(turns));
    const result = await runAgent({
      page,
      origin,
      provider,
      reportText: couponReport,
      trace: createMemoryTrace(),
    });
    expect(result.outcome.kind).toBe('finished');
    if (result.outcome.kind === 'finished') {
      expect(result.outcome.spec.assertion).toMatchObject({ expected: '$35.00' });
      // The rejected finish did not become a step of the test.
      expect(result.outcome.spec.steps).toHaveLength(7);
    }
  });

  it('rejects an assertion with a missing or wrongly typed expected value', async () => {
    const { page, origin } = await open();
    const provider = createScriptedProvider(
      playTurns([
        (p) => act({ type: 'finish', assertion: { ref: ref(p, 'button "Search"'), matcher: 'toHaveText' } }),
        (p) => {
          expect(p).toContain('needs an \\"expected\\" value'.replaceAll('\\', ''));
          return act({ type: 'give_up' });
        },
      ]),
    );
    const result = await runAgent({
      page,
      origin,
      provider,
      reportText: 'x',
      trace: createMemoryTrace(),
    });
    expect(result.outcome.kind).toBe('gave_up');
  });

  it('builds a count assertion from a shared test id', async () => {
    const { page, origin } = await open(['search-trailing-space']);
    const provider = createScriptedProvider(
      playTurns([
        (p) => act({ type: 'fill', ref: ref(p, 'textbox "Search products"'), text: 'mug ' }),
        (p) => act({ type: 'click', ref: ref(p, 'button "Search"') }),
        // The page says no products were found. A correct shop shows a
        // message with two products.
        (p) =>
          act({
            type: 'finish',
            assertion: {
              ref: ref(p, 'paragraph'),
              matcher: 'toHaveText',
              expected: '2 products found for "mug ".',
            },
          }),
      ]),
    );
    const result = await runAgent({
      page,
      origin,
      provider,
      reportText: findBug('search-space').reportText,
      trace: createMemoryTrace(),
    });
    expect(result.outcome.kind).toBe('finished');
    if (result.outcome.kind === 'finished') {
      expect(result.outcome.spec.assertion.target).toEqual({ by: 'testId', value: 'result-count' });
      // The trailing space survived all the way into the test.
      expect(result.outcome.spec.steps[1]).toMatchObject({ type: 'fill', text: 'mug ' });
    }
  });

  it('gives up on the false report, where the shop is right', async () => {
    const { page, origin } = await open();
    const provider = createScriptedProvider(
      playTurns([
        (p) => act({ type: 'click', ref: ref(p, 'button "Add Wireless Mouse to cart"') }),
        (p) => act({ type: 'click', ref: ref(p, 'button "Add Wireless Mouse to cart"') }),
        (p) => act({ type: 'click', ref: ref(p, 'link "Cart"') }),
        (p) => {
          // The page shows free shipping, as it should.
          expect(p).toMatch(/term \[ref=\w+\]: Shipping\n\s+- definition \[ref=\w+\]: Free/);
          return act({ type: 'give_up' }, 'Shipping is free at $50.00, as the shop promises.');
        },
      ]),
    );
    const result = await runAgent({
      page,
      origin,
      provider,
      reportText: findBug('free-shipping').reportText,
      trace: createMemoryTrace(),
    });
    expect(result.outcome).toEqual({
      kind: 'gave_up',
      reason: 'Shipping is free at $50.00, as the shop promises.',
    });
  });
});
