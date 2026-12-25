import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { describeAction, isFinalStatus, type RunView, type StepView } from '@reprolab/shared';
import { statusLook } from '../lib/runText';
import type { RunSource } from '../lib/source';
import { ProofGrid } from './ProofGrid';
import { IconSwap, PauseIcon, PlayIcon, RestartIcon } from './icons';
import { StatusBadge } from './ui';

/** How long each step stays on screen while the replay plays. */
const STEP_MS = 2200;

function stepTitle(step: StepView): string {
  return step.action ? describeAction(step.action) : step.summary;
}

/** "Expect a total" steps can be long, so the first letter is raised and the rest is left alone. */
function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** What is said about one step, or about the verdict at the end. */
function Caption({ title, lines, shown }: { title: string; lines: readonly string[]; shown: boolean }) {
  return (
    <div className={`caption space-y-1 ${shown ? '' : 'caption-hidden'}`}>
      <p className="font-semibold break-words">{title}</p>
      {lines.map((line) => (
        <p key={line} className="max-w-[62ch] text-sm break-words text-on-field-2">
          {line}
        </p>
      ))}
    </div>
  );
}

const BENCH =
  'on-field grid gap-6 rounded-field bg-field p-3 text-on-field sm:p-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8 lg:p-8';

/** The empty player, the same shape as the real one, so nothing jumps when it arrives. */
export function RunPlayerPlaceholder({ steps }: { steps: number }) {
  return (
    <div aria-hidden="true" className={BENCH}>
      <div className="min-w-0">
        <div className="overflow-hidden rounded-panel bg-surface shadow-float">
          <div className="min-h-10 border-b border-line" />
          <div className="aspect-video bg-sunken" />
        </div>
        <div className="mt-5 flex items-start gap-4 px-1">
          <span className="size-12 shrink-0 rounded-full bg-field-deep" />
          <span className="min-h-28 sm:min-h-20" />
        </div>
      </div>
      <div className="space-y-1">
        {Array.from({ length: steps }, (_, index) => (
          <div key={index} className="min-h-11 rounded-control bg-field-deep" />
        ))}
      </div>
    </div>
  );
}

/**
 * A run you can play back: the browser on one side, the steps on the other.
 *
 * Pick a step to see the page as it was after it, or press play. The home page
 * ends the replay with the verdict (`showVerdict`). While a run is live, the
 * player follows the newest step until the visitor picks another one.
 */
export function RunPlayer({
  view,
  source,
  showVerdict = false,
  autoPlay = false,
}: {
  view: RunView;
  source: RunSource;
  showVerdict?: boolean;
  /** Start by itself, once, when half of it is on screen. Never with "reduce motion". */
  autoPlay?: boolean;
}) {
  const { steps } = view;
  const verification = showVerdict ? view.verification : null;
  const last = steps.length - 1 + (verification === null ? 0 : 1);
  const live = !isFinalStatus(view.status);

  // null means "nothing picked": the newest step of a live run, else the first.
  const [picked, setPicked] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const index = Math.min(picked ?? (live ? last : 0), last);
  const step = steps[index];
  const atVerdict = verification !== null && index === last;

  const rows: Row[] = steps.map((item) => ({
    number: item.number,
    text: sentence(stepTitle(item)),
    failed: !item.ok,
  }));
  if (verification !== null) {
    rows.push({ number: steps.length + 1, text: 'Run the test 6 times and decide', failed: false });
  }

  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = root.current;
    if (!autoPlay || element === null) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setPlaying(true);
          observer.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [autoPlay]);

  useEffect(() => {
    if (!playing) return undefined;
    const timer = setTimeout(() => {
      const next = Math.min(index + 1, last);
      setPicked(next);
      if (next === last) setPlaying(false);
    }, STEP_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [playing, index, last]);

  // Cut the picked copy of the list down to the picked step. The first time, and when the page changes
  // size, it is simply put there. After that it slides.
  const list = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const listElement = list.current;
    const barElement = bar.current;
    if (listElement === null || barElement === null) return undefined;
    const place = (): void => {
      const row = listElement.querySelector<HTMLElement>('[aria-current="step"]');
      if (row === null) return;
      const top = row.offsetTop;
      const bottom = listElement.offsetHeight - top - row.offsetHeight;
      barElement.style.clipPath = `inset(${String(top)}px 0 ${String(bottom)}px round var(--radius-control))`;
    };
    place();
    const slide = requestAnimationFrame(() => {
      barElement.classList.add('step-bar');
    });
    let width = listElement.offsetWidth;
    const observer = new ResizeObserver(() => {
      if (listElement.offsetWidth === width) return;
      width = listElement.offsetWidth;
      barElement.classList.remove('step-bar');
      place();
    });
    observer.observe(listElement);
    return () => {
      cancelAnimationFrame(slide);
      observer.disconnect();
    };
  }, [index, rows.length]);

  const pick = (next: number): void => {
    setPlaying(false);
    setPicked(next);
  };
  const toggle = (): void => {
    if (!playing && index === last) setPicked(0);
    setPlaying(!playing);
  };

  const playLabel = playing
    ? 'Pause the replay'
    : index === last
      ? 'Play the replay again'
      : 'Play the replay';

  return (
    <div
      ref={root}
      className={BENCH}
    >
      <div className="min-w-0">
        <div className="overflow-hidden rounded-panel bg-surface text-ink shadow-float">
          <div className="flex min-h-10 items-center gap-3 border-b border-line px-4 text-xs text-ink-2">
            <span className="shrink-0 font-medium text-ink">
              {atVerdict ? 'Test runner' : 'Demo shop'}
            </span>
            <span translate="no" className="min-w-0 truncate font-mono">
              {atVerdict ? 'repro.spec.ts' : (step?.url ?? '')}
            </span>
          </div>
          <div className="relative aspect-video bg-sunken">
            {/* All of them are here from the start, so a step never waits for its picture. */}
            {steps.map((item, itemIndex) =>
              item.hasScreenshot ? (
                <img
                  key={item.number}
                  src={source.screenshotUrl(item.number)}
                  alt={`The page after step ${String(item.number)}`}
                  width={1280}
                  height={720}
                  decoding="sync"
                  className={`frame absolute inset-0 size-full object-cover ${
                    itemIndex === index ? '' : 'frame-hidden'
                  }`}
                />
              ) : null,
            )}
            {step !== undefined && !step.hasScreenshot && (
              <p className="absolute inset-0 z-1 grid place-items-center text-sm text-ink-2">
                No screenshot for this step
              </p>
            )}
            {verification !== null && (
              <div
                className={`frame absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface sm:gap-8 ${
                  atVerdict ? '' : 'frame-hidden'
                }`}
              >
                <ProofGrid
                  bugOn={verification.bugOn}
                  bugOff={verification.bugOff}
                  animate={atVerdict}
                />
                {/* The verdict comes last, after the sixth result. */}
                <span className={atVerdict ? 'animate-cell-in [animation-delay:1050ms]' : ''}>
                  <StatusBadge status={view.status} />
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="mt-5 flex items-start gap-4 px-1">
          <button
            type="button"
            onClick={toggle}
            disabled={last === 0}
            aria-label={playLabel}
            className="press flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-full bg-accent text-field hover:bg-on-field disabled:hidden"
          >
            <IconSwap
              shown={playing ? 1 : index === last ? 2 : 0}
              icons={[<PlayIcon key="play" />, <PauseIcon key="pause" />, <RestartIcon key="again" />]}
            />
          </button>
          {/*
           * Every caption lies in the same place and only one is visible. The
           * longest sets the height, so the page never jumps between steps.
           */}
          <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)]">
            {steps.map((item, itemIndex) => (
              <Caption
                key={item.number}
                shown={itemIndex === index}
                title={sentence(stepTitle(item))}
                lines={[
                  ...(item.reason === '' ? [] : [`Why: ${item.reason}`]),
                  ...(item.observation === '' ? [] : [`Result: ${item.observation}`]),
                ]}
              />
            ))}
            {verification !== null && (
              <Caption
                shown={atVerdict}
                title={statusLook(view.status).label}
                lines={[
                  `${statusLook(view.status).meaning} Six real test runs decide. The AI does not get a vote.`,
                ]}
              />
            )}
          </div>
        </div>
      </div>

      <div ref={list} className="relative min-w-0 self-start">
        <ol className="space-y-1" aria-label="Steps of this run">
          {rows.map((row, rowIndex) => (
            <li key={row.number}>
              <button
                type="button"
                onClick={() => {
                  pick(rowIndex);
                }}
                aria-current={rowIndex === index ? 'step' : undefined}
                className={`press cursor-pointer text-on-field-2 hover:bg-field-deep hover:text-on-field ${ROW}`}
              >
                <RowText row={row} />
              </button>
            </li>
          ))}
        </ol>
        {/*
         * The same list again in the "picked" colours, cut down to one row. When
         * the cut-out slides, each letter changes colour exactly at its edge.
         */}
        <div
          ref={bar}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 space-y-1 bg-accent text-field"
        >
          {rows.map((row) => (
            <div key={row.number} className={ROW}>
              <RowText row={row} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface Row {
  number: number;
  text: string;
  failed: boolean;
}

const ROW = 'flex min-h-11 w-full gap-3 rounded-control px-3 py-2.5 text-left text-sm font-medium';

function RowText({ row }: { row: Row }) {
  return (
    <>
      <span className="w-5 shrink-0 text-right tabular-nums">{row.number}</span>
      <span className="min-w-0 break-words">
        {row.text}
        {row.failed && <span className="block font-semibold">Did not work</span>}
      </span>
    </>
  );
}
