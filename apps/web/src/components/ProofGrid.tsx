import type { TestOutcome } from '@reprolab/shared';
import { proofCells, proofSentence, type ProofCell } from '../lib/proof';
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
  lg: { cell: 'size-12 sm:size-14', icon: 'size-7 sm:size-8', gap: 'gap-2.5', label: 'text-sm' },
  md: { cell: 'size-9', icon: 'size-5', gap: 'gap-2', label: 'text-sm' },
} as const;

const CELL_CLASS: Record<ProofCell['state'], string> = {
  fail: 'bg-bad text-surface',
  pass: 'bg-good text-surface',
  broken: 'bg-warn text-surface',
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
      className={`flex items-center justify-center rounded-cell ${look.cell} ${CELL_CLASS[cell.state]} ${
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
  /** Fill the cells in one after another. Used once, on the home page. */
  animate?: boolean;
}) {
  const look = SIZE[size];
  const rows = [
    { label: 'Bug on', cells: proofCells(bugOn) },
    { label: 'Bug off', cells: proofCells(bugOff) },
  ];
  return (
    <div role="img" aria-label={proofSentence(bugOn, bugOff)} className={`inline-grid ${look.gap}`}>
      {rows.map((row, rowIndex) => (
        <div key={row.label} className={`flex items-center ${look.gap}`}>
          <span aria-hidden="true" className={`w-14 font-medium text-ink-2 ${look.label}`}>
            {row.label}
          </span>
          {row.cells.map((cell, index) => (
            <Cell
              key={index}
              cell={cell}
              size={size}
              delayMs={animate ? 250 + (rowIndex * row.cells.length + index) * 110 : null}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
