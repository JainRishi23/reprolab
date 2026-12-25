import { describe, expect, it } from 'vitest';
import { RUN_STATUSES, type RunView } from '@reprolab/shared';
import { formatDuration, smokeProgress, statusLook } from './runText.js';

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
    steps: [],
    ...overrides,
  };
}

const step = {
  number: 1,
  action: { type: 'goto' as const, path: '/' },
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
