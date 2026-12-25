import { describe, expect, it } from 'vitest';
import { RUN_STATUSES, type RunView } from '@reprolab/shared';
import {
  formatDuration,
  outcomeLook,
  progressOf,
  reportProgress,
  smokeProgress,
  statusLook,
  titleOf,
} from './runText.js';

function view(overrides: Partial<RunView> = {}): RunView {
  return {
    id: 'a'.repeat(24),
    bugId: 'smoke',
    status: 'QUEUED',
    stage: 'setup',
    createdAt: '2026-12-24T10:00:00.000Z',
    startedAt: null,
    finishedAt: null,
    githubRunUrl: null,
    failureReason: null,
    plan: null,
    llm: null,
    verification: null,
    artifacts: [],
    steps: [],
    ...overrides,
  };
}

const step = {
  number: 1,
  summary: 'open /',
  action: { type: 'goto' as const, path: '/' },
  ok: true,
  reason: '',
  observation: '',
  url: '',
  hasScreenshot: true,
  createdAt: '2026-12-24T10:00:30.000Z',
};

const states = (v: RunView): string[] => smokeProgress(v).map((s) => s.state);

describe('statusLook', () => {
  it('has a label for every status', () => {
    for (const status of RUN_STATUSES) {
      expect(statusLook(status).label.length).toBeGreaterThan(0);
    }
  });

  it('never shows an error as good', () => {
    expect(statusLook('ERROR').tone).toBe('bad');
    expect(statusLook('SMOKE_OK').tone).toBe('good');
  });
});

describe('smokeProgress', () => {
  it('queued: waiting for the runner', () => {
    expect(states(view())).toEqual(['done', 'current', 'todo', 'todo']);
  });

  it('runner reported in: waiting for the browser', () => {
    expect(states(view({ status: 'RUNNING', stage: 'setup' }))).toEqual([
      'done',
      'done',
      'current',
      'todo',
    ]);
  });

  it('step received: waiting for the result', () => {
    expect(states(view({ status: 'RUNNING', stage: 'exploring', steps: [step] }))).toEqual([
      'done',
      'done',
      'done',
      'current',
    ]);
  });

  it('passed: everything is done', () => {
    const finished = view({
      status: 'SMOKE_OK',
      stage: 'done',
      steps: [step],
      finishedAt: '2026-12-24T10:01:00.000Z',
    });
    expect(states(finished)).toEqual(['done', 'done', 'done', 'done']);
  });

  it('failed early: later steps are not shown as done or in progress', () => {
    const failed = view({
      status: 'ERROR',
      stage: 'done',
      finishedAt: '2026-12-24T10:01:00.000Z',
    });
    expect(states(failed)).toEqual(['done', 'todo', 'todo', 'todo']);
  });
});

describe('reportProgress', () => {
  const report = (overrides: Partial<RunView> = {}): RunView =>
    view({ bugId: 'coupon-total', ...overrides });
  const plan = { steps: ['a'], expected: 'b', reported: 'c' };
  const verification = {
    bugOn: ['assertion_fail' as const],
    bugOff: ['pass' as const],
    testCode: 'x',
  };
  const of = (v: RunView): string[] => reportProgress(v).map((s) => s.state);

  it('queued: waiting for the runner', () => {
    expect(of(report())).toEqual(['done', 'current', 'todo', 'todo', 'todo', 'todo']);
  });

  it('runner started: waiting for the plan', () => {
    expect(of(report({ status: 'RUNNING', stage: 'planning' }))).toEqual([
      'done',
      'done',
      'current',
      'todo',
      'todo',
      'todo',
    ]);
  });

  it('plan made: the agent is using the shop', () => {
    expect(of(report({ status: 'RUNNING', stage: 'exploring', plan }))).toEqual([
      'done',
      'done',
      'done',
      'current',
      'todo',
      'todo',
    ]);
  });

  it('verifying: the test is being run', () => {
    expect(of(report({ status: 'RUNNING', stage: 'verifying', plan }))).toEqual([
      'done',
      'done',
      'done',
      'done',
      'current',
      'todo',
    ]);
  });

  it('finished with a verdict: everything is done', () => {
    const done = report({
      status: 'REPRODUCED',
      stage: 'done',
      plan,
      verification,
      finishedAt: '2026-12-24T10:05:00.000Z',
    });
    expect(of(done)).toEqual(['done', 'done', 'done', 'done', 'done', 'done']);
  });

  it('the agent gave up: no verification, but there is a verdict', () => {
    const gaveUp = report({
      status: 'NOT_REPRODUCED',
      stage: 'done',
      plan,
      startedAt: '2026-12-24T10:00:05.000Z',
      finishedAt: '2026-12-24T10:05:00.000Z',
    });
    expect(of(gaveUp).at(-1)).toBe('done');
  });

  it('an error early on: nothing after it is shown as done or in progress', () => {
    const failed = report({
      status: 'ERROR',
      stage: 'done',
      finishedAt: '2026-12-24T10:01:00.000Z',
    });
    expect(of(failed)).toEqual(['done', 'todo', 'todo', 'todo', 'todo', 'todo']);
  });

  it('progressOf picks the right list for the kind of run', () => {
    expect(progressOf(view())).toHaveLength(4);
    expect(progressOf(report())).toHaveLength(6);
  });
});

describe('labels', () => {
  it('names a run by its report title', () => {
    expect(titleOf({ bugId: 'cart-refresh' })).toBe('My cart is empty after I refresh the page');
    expect(titleOf({ bugId: 'smoke' })).toBe('Deployment check');
  });

  it('has a label for every test outcome, and only a pass looks good', () => {
    expect(outcomeLook('pass')).toEqual({ label: 'Passed', tone: 'good' });
    expect(outcomeLook('assertion_fail').tone).toBe('bad');
    expect(outcomeLook('setup_fail').tone).toBe('warn');
    expect(outcomeLook('crash').tone).toBe('warn');
  });

  it('explains every status in one sentence', () => {
    for (const status of RUN_STATUSES) {
      expect(statusLook(status).meaning.length).toBeGreaterThan(10);
    }
  });
});

describe('formatDuration', () => {
  it.each([
    [0, '0 s'],
    [48_400, '48 s'],
    [60_000, '1 min 0 s'],
    [125_000, '2 min 5 s'],
    [-5, '0 s'],
  ])('formats %s ms as %s', (ms, text) => {
    expect(formatDuration(ms)).toBe(text);
  });
});
