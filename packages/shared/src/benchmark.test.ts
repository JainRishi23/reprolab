import { describe, expect, it } from 'vitest';
import { BenchmarkSchema, summarizeRow, type BenchmarkRow } from './benchmark.js';

const trial = (status: BenchmarkRow['trials'][number]['status'], actions: number, seconds: number) => ({
  status,
  actions,
  seconds,
  reason: 'x',
  at: '2026-12-25T10:00:00.000Z',
});

describe('summarizeRow', () => {
  it('counts a trial as correct only when it matches the right answer', () => {
    const row: BenchmarkRow = {
      bugId: 'coupon-total',
      expected: 'REPRODUCED',
      trials: [
        trial('REPRODUCED', 8, 100),
        trial('NOT_REPRODUCED', 20, 300),
        trial('FLAKY', 9, 120),
        trial('ERROR', 3, 40),
      ],
    };
    expect(summarizeRow(row)).toEqual({
      total: 4,
      correct: 1,
      errors: 1,
      flaky: 1,
      avgActions: 10,
      avgSeconds: 140,
    });
  });

  it('for the false report, the right answer is "not reproduced"', () => {
    const row: BenchmarkRow = {
      bugId: 'free-shipping',
      expected: 'NOT_REPRODUCED',
      trials: [trial('NOT_REPRODUCED', 5, 60), trial('REPRODUCED', 7, 90)],
    };
    expect(summarizeRow(row)).toMatchObject({ total: 2, correct: 1 });
  });

  it('handles a report with no trials yet', () => {
    const row: BenchmarkRow = { bugId: 'cart-refresh', expected: 'REPRODUCED', trials: [] };
    expect(summarizeRow(row)).toEqual({
      total: 0,
      correct: 0,
      errors: 0,
      flaky: 0,
      avgActions: 0,
      avgSeconds: 0,
    });
  });
});

describe('BenchmarkSchema', () => {
  it('accepts null, which means "not run yet"', () => {
    expect(BenchmarkSchema.parse(null)).toBeNull();
  });

  it('rejects a status that is not one of the four final ones', () => {
    const bad = {
      generatedAt: '2026-12-25T10:00:00.000Z',
      llmProvider: 'groq',
      llmModel: 'm',
      rows: [{ bugId: 'coupon-total', expected: 'REPRODUCED', trials: [trial('RUNNING' as never, 1, 1)] }],
    };
    expect(BenchmarkSchema.safeParse(bad).success).toBe(false);
  });
});
