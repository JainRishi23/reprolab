import type { TestOutcome } from '@reprolab/shared';
import { proofCells, proofCount, proofSentence, type ProofCell } from '../lib/proof';
import { AlertIcon, CheckIcon, CrossIcon } from './icons';

/**
 * The proof grid: the six test runs that decide a verdict.
 *
 * Top row: the test with the bug switched on. Bottom row: with it off. A bug
 * is "reproduced" only when the top row is three failures on the assertion
 * and the bottom row is three passes. This picture is the site's main idea,
 * so it appears in the logo, on the home page and on every run.
 *
 * Each cell has its own shape (a cross, a tick, a mark, or an empty dashed
 * box), so the grid reads without colour. Screen readers get one sentence.
 */
const SIZE = {
  lg: { cell: 'size-8 sm:size-11', icon: 'size-5 sm:size-6', gap: 'gap-1.5 sm:gap-2', row: 'gap-x-4 min-[360px]:gap-x-8 py-3 sm:gap-x-14 sm:py-4', label: 'text-base' },
  md: { cell: 'size-8', icon: 'size-4.5', gap: 'gap-1.5', row: 'gap-x-6 py-2.5', label: 'text-sm' },
} as const;

/** A soft tint with a coloured mark on it, so six results do not shout. */
const CELL_CLASS: Record<ProofCell['state'], string> = {
  fail: 'bg-bad-soft text-bad',
  pass: 'bg-good-soft text-good',
  broken: 'bg-warn-soft text-warn',
  pending: 'border-2 border-dashed border-line-strong',
};

function Cell({
  cell,
  size,
  delayMs,
}: {
  cell: ProofCell;
  size: keyof typeof SIZE;
  delayMs: number | null;
}) {
  const look = SIZE[size];
  return (
    <span
      className={`flex items-center shrink-0 justify-center rounded-full ${look.cell} ${CELL_CLASS[cell.state]} ${
        delayMs !== null && cell.state !== 'pending' ? 'animate-cell-in' : ''
      }`}
      style={delayMs === null ? undefined : { animationDelay: `${String(delayMs)}ms` }}
    >
      {cell.state === 'fail' && <CrossIcon className={look.icon} />}
      {cell.state === 'pass' && <CheckIcon className={look.icon} />}
      {cell.state === 'broken' && <AlertIcon className={look.icon} />}
    </span>
  );
}

export function ProofGrid({
  bugOn,
  bugOff,
  size = 'lg',
  animate = false,
}: {
  bugOn: readonly TestOutcome[];
  bugOff: readonly TestOutcome[];
  size?: keyof typeof SIZE;
  /** Fill the cells in one after another. Used at the end of a replay. */
  animate?: boolean;
}) {
  const look = SIZE[size];
  const rows = [
    { label: 'With the bug', outcomes: bugOn },
    { label: 'Without the bug', outcomes: bugOff },
  ];
  return (
    <div
      role="img"
      aria-label={proofSentence(bugOn, bugOff)}
      className="inline-block divide-y divide-line"
    >
      {rows.map((row, rowIndex) => {
        const cells = proofCells(row.outcomes);
        return (
          <div
            key={row.label}
            className={`flex items-center justify-between first:pt-0 last:pb-0 ${look.row}`}
          >
            <span aria-hidden="true" className="whitespace-nowrap">
              <span className={`block font-semibold text-ink ${look.label}`}>
                {proofCount(row.outcomes)}
              </span>
              <span className="block text-xs text-ink-2">{row.label}</span>
            </span>
            <span className={`flex ${look.gap}`}>
              {cells.map((cell, index) => (
                <Cell
                  key={index}
                  cell={cell}
                  size={size}
                  delayMs={animate ? 250 + (rowIndex * cells.length + index) * 110 : null}
                />
              ))}
            </span>
          </div>
        );
      })}
    </div>
  );
}
