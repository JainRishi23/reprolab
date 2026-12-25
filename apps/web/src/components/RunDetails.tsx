import { useEffect, useState } from 'react';
import {
  ConsoleEntrySchema,
  NetworkEntrySchema,
  findBug,
  isFinalStatus,
  type ConsoleEntry,
  type NetworkEntry,
  type RunView,
  type TestOutcome,
} from '@reprolab/shared';
import { z } from 'zod';
import { isScripted } from '../lib/recorded';
import {
  formatDuration,
  formatWhen,
  outcomeLook,
  progressOf,
  statusLook,
  titleOf,
} from '../lib/runText';
import type { RunSource } from '../lib/source';
import { isCleanProof } from '../lib/proof';
import { ProofGrid } from './ProofGrid';
import { RunPlayer } from './RunPlayer';
import { CheckIcon, CopyIcon, ExternalIcon, IconSwap } from './icons';
import {
  Callout,
  LINK,
  MEASURE,
  MUTED,
  Panel,
  PanelHeading,
  StatusBadge,
  buttonClass,
  type Tone,
} from './ui';

const SECTION_TITLE = 'display text-2xl sm:text-3xl';

/** Ticks once a second while a run is going, so the elapsed time moves. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [active]);
  return now;
}

function Elapsed({ view }: { view: RunView }) {
  const running = view.finishedAt === null;
  const now = useNow(running);
  const end = view.finishedAt === null ? now : Date.parse(view.finishedAt);
  return (
    <span className={`text-sm tabular-nums ${MUTED}`}>
      {running ? 'Elapsed' : 'Took'} {formatDuration(end - Date.parse(view.createdAt))}
    </span>
  );
}

const MARK_WORDS = { done: 'Done', current: 'In progress', todo: 'Not started' } as const;

/** The stages of a run as a numbered track. They happen in this order. */
function Progress({ view }: { view: RunView }) {
  const items = progressOf(view);
  return (
    <ol>
      {items.map((item, index) => {
        const last = index === items.length - 1;
        return (
          <li key={item.label} className="relative flex gap-3 pb-4 last:pb-0">
            {/* The line that joins this stage to the next one. */}
            {!last && (
              <span
                aria-hidden="true"
                className={`absolute top-7 bottom-0 left-[0.8125rem] w-px ${
                  item.state === 'done' ? 'bg-good' : 'bg-line'
                }`}
              />
            )}
            <span
              aria-hidden="true"
              className={`relative flex size-[1.6875rem] shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                item.state === 'done'
                  ? 'bg-good text-surface'
                  : item.state === 'current'
                    ? 'border-2 border-brand text-brand'
                    : 'border border-line-strong text-ink-2'
              }`}
            >
              {item.state === 'done' ? <CheckIcon className="size-4" /> : index + 1}
              {item.state === 'current' && (
                <span className="absolute inset-[-5px] animate-ping rounded-full border border-brand opacity-60" />
              )}
            </span>
            <span
              className={`pt-0.5 text-sm ${
                item.state === 'todo' ? MUTED : item.state === 'current' ? 'font-semibold' : ''
              }`}
            >
              <span className="sr-only">{MARK_WORDS[item.state]}: </span>
              {item.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function ProgressPanel({ view }: { view: RunView }) {
  return (
    <Panel labelledBy="progress-heading">
      <PanelHeading id="progress-heading">Progress</PanelHeading>
      <div className="mt-4">
        <Progress view={view} />
      </div>
      {view.status === 'QUEUED' && (
        <p className={`mt-4 text-sm ${MUTED} ${MEASURE}`}>
          GitHub needs a moment to hand out a machine and install the browser. The first step
          usually arrives in about a minute.
        </p>
      )}
    </Panel>
  );
}

function PlanPanel({ view }: { view: RunView }) {
  if (view.bugId === 'smoke') return null;
  return (
    <Panel labelledBy="plan-heading">
      <PanelHeading id="plan-heading">The agent&apos;s plan</PanelHeading>
      {view.plan === null ? (
        <p className={`mt-2 text-sm ${MUTED}`}>
          {isFinalStatus(view.status)
            ? 'The run ended before the agent made a plan.'
            : 'Waiting for the agent to read the report…'}
        </p>
      ) : (
        <>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm marker:font-semibold marker:text-ink-2">
            {view.plan.steps.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
          <dl className="mt-4 space-y-3 border-t border-line pt-4 text-sm">
            <div>
              <dt className={`font-medium ${MUTED}`}>Expected</dt>
              <dd>{view.plan.expected}</dd>
            </div>
            <div>
              <dt className={`font-medium ${MUTED}`}>Reported</dt>
              <dd>{view.plan.reported}</dd>
            </div>
          </dl>
        </>
      )}
    </Panel>
  );
}

/** The plain facts about a run: when, which model, where the log is. */
function FactsPanel({ view }: { view: RunView }) {
  return (
    <Panel labelledBy="facts-heading">
      <PanelHeading id="facts-heading">About this run</PanelHeading>
      <dl className="mt-3 space-y-3 text-sm">
        <div>
          <dt className={`font-medium ${MUTED}`}>Started</dt>
          <dd>{formatWhen(view.createdAt)}</dd>
        </div>
        <div>
          <dt className={`font-medium ${MUTED}`}>AI model</dt>
          <dd translate="no" className="font-mono text-xs break-all">
            {view.llm === null ? 'none' : `${view.llm.provider} / ${view.llm.model}`}
          </dd>
        </div>
        <div>
          <dt className={`font-medium ${MUTED}`}>Run id</dt>
          <dd translate="no" className="font-mono text-xs break-all">
            {view.id}
          </dd>
        </div>
      </dl>
      {view.githubRunUrl !== null && (
        <a
          href={view.githubRunUrl}
          target="_blank"
          rel="noreferrer"
          className={`mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm ${LINK}`}
        >
          View the GitHub Actions log
          <ExternalIcon className="size-4" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      )}
    </Panel>
  );
}

/** What the browser did, as a replay. While a run is live it follows the newest step. */
function Steps({ view, source }: { view: RunView; source: RunSource }) {
  return (
    <section aria-labelledby="steps-heading" className="space-y-5">
      <h2 id="steps-heading" className={SECTION_TITLE}>
        {view.bugId === 'smoke' ? 'What the browser did' : 'What the agent did'}
      </h2>
      {view.steps.length === 0 ? (
        <p className={MUTED}>
          {isFinalStatus(view.status)
            ? 'No steps were recorded for this run.'
            : 'No steps yet. They appear here as the browser acts.'}
        </p>
      ) : (
        <RunPlayer view={view} source={source} />
      )}
    </section>
  );
}

/** The six runs in words, under the grid, for anyone who wants the detail. */
function OutcomeList({ label, outcomes }: { label: string; outcomes: readonly TestOutcome[] }) {
  return (
    <div>
      <dt className="text-sm font-medium">{label}</dt>
      <dd className={`mt-1 text-sm ${MUTED}`}>
        {outcomes.length === 0
          ? 'Not run.'
          : `${outcomes
              .map(
                (outcome, index) =>
                  `Run ${String(index + 1)}: ${outcomeLook(outcome).label.toLowerCase()}`,
              )
              .join('. ')}.`}
      </dd>
    </div>
  );
}

function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="mt-3 overflow-hidden rounded-control border border-line">
      <div className="flex items-center justify-between gap-3 border-b border-line bg-surface py-1 pr-1 pl-3 sm:pl-4">
        <span translate="no" className="min-w-0 truncate font-mono text-xs text-ink-2">
          repro.spec.ts
        </span>
        <button type="button" onClick={() => void copy()} className={buttonClass('secondary')}>
          <IconSwap
            shown={copied ? 1 : 0}
            icons={[
              <CopyIcon key="copy" className="size-4" />,
              <CheckIcon key="done" className="size-4" />,
            ]}
          />
          {/* Both labels share one place, so the button keeps its width. */}
          <span aria-live="polite" className="grid text-left">
            <span className="[grid-area:1/1]">{copied ? 'Copied' : 'Copy the test'}</span>
            <span aria-hidden="true" className="invisible [grid-area:1/1]">
              Copy the test
            </span>
          </span>
        </button>
      </div>
      {/* tabIndex makes the scrolling area reachable by keyboard. */}
      <pre
        tabIndex={0}
        translate="no"
        aria-label="Generated Playwright test"
        className="max-h-[32rem] overflow-auto bg-sunken p-4 font-mono text-xs leading-relaxed"
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}

const TONE_BAND: Record<Tone, string> = {
  good: 'bg-good-soft [--word:var(--good)]',
  bad: 'bg-bad-soft [--word:var(--bad)]',
  warn: 'bg-warn-soft [--word:var(--warn)]',
  active: 'bg-brand-soft [--word:var(--brand)]',
  neutral: 'bg-sunken [--word:var(--ink)]',
};

/** The result of a finished run, as the largest thing on the page. */
function Verdict({ view }: { view: RunView }) {
  const look = statusLook(view.status);
  const { verification } = view;
  return (
    <section
      aria-labelledby="verdict-heading"
      className={`rounded-field p-4 sm:p-10 ${TONE_BAND[look.tone]}`}
    >
      <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0 space-y-4">
          <h2 id="verdict-heading" className="display text-3xl text-(--word) sm:text-5xl">
            <span className="sr-only">{view.bugId === 'smoke' ? 'Result' : 'Verdict'}: </span>
            {look.label}
          </h2>
          <p className={`text-lg ${MEASURE}`}>{look.meaning}</p>
          {/* A clean proof says this already, in the grid. */}
          {view.failureReason !== null && view.status !== 'REPRODUCED' && (
            <p className={MEASURE}>{view.failureReason}</p>
          )}
          {verification !== null && (
            <p className={`text-sm ${MEASURE}`}>
              The verdict comes from running the test, not from the AI. A fresh shop was started
              for every run.
            </p>
          )}
        </div>
        {verification !== null && (
          <div className="justify-self-start rounded-panel bg-surface p-4 sm:p-7">
            <ProofGrid bugOn={verification.bugOn} bugOff={verification.bugOff} />
          </div>
        )}
      </div>
      {/* A clean result needs no legend. A mixed one lists each run in words. */}
      {verification !== null && !isCleanProof(verification.bugOn, verification.bugOff) && (
        <dl className="mt-8 grid gap-x-8 gap-y-3 rounded-panel bg-surface p-5 sm:grid-cols-2 sm:p-7">
          <OutcomeList label="With the bug switched on" outcomes={verification.bugOn} />
          <OutcomeList label="With the bug switched off" outcomes={verification.bugOff} />
        </dl>
      )}
    </section>
  );
}

function GeneratedTest({ code }: { code: string }) {
  return (
    <Panel labelledBy="test-heading" className="min-w-0">
      <PanelHeading id="test-heading">The generated test</PanelHeading>
      <p className={`mt-2 text-sm ${MUTED} ${MEASURE}`}>
        Written by a fixed template from the agent&apos;s steps. The AI did not write this code.
      </p>
      <CodeBlock code={code} />
    </Panel>
  );
}

type Loaded<T> = { state: 'loading' } | { state: 'error' } | { state: 'ready'; items: T[] };

function useLog<T>(url: string | null, schema: z.ZodType<T>): Loaded<T> {
  const [loaded, setLoaded] = useState<Loaded<T>>({ state: 'loading' });
  useEffect(() => {
    if (url === null) return undefined;
    let cancelled = false;
    fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error('not ok');
        return response.json();
      })
      .then((json: unknown) => {
        if (!cancelled) setLoaded({ state: 'ready', items: z.array(schema).parse(json) });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ state: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [url, schema]);
  return loaded;
}

function ConsoleLog({ url }: { url: string }) {
  const log = useLog<ConsoleEntry>(url, ConsoleEntrySchema);
  if (log.state === 'loading') return <p className={`text-sm ${MUTED}`}>Loading…</p>;
  if (log.state === 'error') return <p className={`text-sm ${MUTED}`}>Could not load the console log.</p>;
  if (log.items.length === 0) {
    return <p className={`text-sm ${MUTED}`}>No console errors or warnings.</p>;
  }
  return (
    <ul translate="no" className="space-y-1.5 font-mono text-xs">
      {log.items.map((entry, index) => (
        <li key={index} className="break-words">
          <span className={`font-medium ${entry.level === 'error' ? 'text-bad' : 'text-warn'}`}>
            {entry.level}
          </span>{' '}
          {entry.text}
        </li>
      ))}
    </ul>
  );
}

function NetworkLog({ url }: { url: string }) {
  const log = useLog<NetworkEntry>(url, NetworkEntrySchema);
  if (log.state === 'loading') return <p className={`text-sm ${MUTED}`}>Loading…</p>;
  if (log.state === 'error') return <p className={`text-sm ${MUTED}`}>Could not load the network log.</p>;
  if (log.items.length === 0) return <p className={`text-sm ${MUTED}`}>No API calls were made.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Calls the page made to the shop&apos;s API</caption>
        <thead className={MUTED}>
          <tr>
            <th scope="col" className="py-1.5 pr-4 font-medium">
              Method
            </th>
            <th scope="col" className="py-1.5 pr-4 font-medium">
              Path
            </th>
            <th scope="col" className="py-1.5 font-medium">
              Status
            </th>
          </tr>
        </thead>
        <tbody translate="no" className="font-mono text-xs">
          {log.items.map((entry, index) => {
            const failed = entry.status === null || entry.status >= 400;
            return (
              <tr key={index} className="border-t border-line">
                <td className="py-1.5 pr-4">{entry.method}</td>
                <td className="py-1.5 pr-4 break-all">{entry.path}</td>
                <td className={`py-1.5 tabular-nums ${failed ? 'font-medium text-bad' : ''}`}>
                  {entry.status ?? 'failed'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Evidence({ view, source }: { view: RunView; source: RunSource }) {
  if (view.bugId === 'smoke') return null;
  const has = (type: RunView['artifacts'][number]): boolean => view.artifacts.includes(type);
  const waiting = !isFinalStatus(view.status);
  const missing = waiting ? 'Not available yet.' : 'Not recorded for this run.';
  return (
    <section aria-labelledby="evidence-heading" className="space-y-5">
      <h2 id="evidence-heading" className={SECTION_TITLE}>
        Evidence from the browser
      </h2>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <Panel as="div">
          <h3 className="text-lg font-semibold">Video</h3>
          {has('video') ? (
            <video
              controls
              preload="metadata"
              width={1280}
              height={720}
              src={source.artifactUrl('video')}
              className="mt-4 aspect-video h-auto w-full rounded-control bg-sunken"
            >
              {/* The video has no sound, so there is nothing to caption. */}
            </video>
          ) : (
            <p className={`mt-2 text-sm ${MUTED}`}>{missing}</p>
          )}
        </Panel>
        <div className="min-w-0 space-y-6">
          <Panel as="div">
            <h3 className="text-lg font-semibold">Network calls</h3>
            <div className="mt-3">
              {has('network_log') ? (
                <NetworkLog url={source.artifactUrl('network_log')} />
              ) : (
                <p className={`text-sm ${MUTED}`}>{missing}</p>
              )}
            </div>
          </Panel>
          <Panel as="div">
            <h3 className="text-lg font-semibold">Console errors</h3>
            <div className="mt-3">
              {has('console_log') ? (
                <ConsoleLog url={source.artifactUrl('console_log')} />
              ) : (
                <p className={`text-sm ${MUTED}`}>{missing}</p>
              )}
            </div>
          </Panel>
        </div>
      </div>
    </section>
  );
}

export interface RunDetailsProps {
  view: RunView;
  source: RunSource;
  /** Shown for a live run: "Live stream" or "Checking every 3 seconds". */
  liveNote?: string | null;
}

/**
 * Everything about one run. Used for live runs and for recorded ones.
 *
 * The order is the order of the questions a visitor has: what was reported,
 * what was the result, how did it get there, and what is the proof. The markup
 * is in that same order on every screen size, so the keyboard follows the eye.
 */
export function RunDetails({ view, source, liveNote }: RunDetailsProps) {
  const bug = findBug(view.bugId);
  const scripted = isScripted(view.llm?.provider);
  const finished = isFinalStatus(view.status);
  const testCode = view.verification?.testCode ?? null;

  return (
    <div className="animate-appear space-y-14 sm:space-y-20">
      <div className="space-y-8 sm:space-y-10">
        <header className="space-y-6">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {/* Screen readers hear each status change. */}
            <div role="status" aria-live="polite">
              <StatusBadge status={view.status} />
            </div>
            <Elapsed view={view} />
            {liveNote != null && <span className={`text-sm ${MUTED}`}>{liveNote}</span>}
          </div>
          <h1 id="page-title" tabIndex={-1} className="display max-w-[24ch] text-3xl sm:text-4xl">
            {titleOf(view)}
          </h1>
          {bug.kind === 'check' ? (
            <p className={`text-lg ${MUTED} ${MEASURE}`}>{bug.reportText}</p>
          ) : (
            <blockquote className={`text-lg ${MUTED} ${MEASURE}`}>
              &ldquo;{bug.reportText}&rdquo;
            </blockquote>
          )}
          {source.recorded && (
            <Callout tone="info" role="note">
              <p>
                <strong>Recorded run</strong> from {formatWhen(view.createdAt)}. This is a replay,
                not a live run.
              </p>
            </Callout>
          )}
          {scripted && (
            <Callout tone="warn" role="note">
              <p>
                <strong>No AI was used in this run.</strong> The actions were chosen by a fixed
                script that stands in for the AI model in tests. The browser, the shop, the
                generated test and the verification are real.
              </p>
            </Callout>
          )}
        </header>

        {/* The result when the run is over, the progress while it is going. */}
        {finished ? <Verdict view={view} /> : <ProgressPanel view={view} />}
      </div>

      <Steps view={view} source={source} />

      {bug.kind === 'report' && (
        <div
          className={`grid items-start gap-6 ${
            testCode === null ? '' : 'lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]'
          }`}
        >
          {testCode !== null && <GeneratedTest code={testCode} />}
          <PlanPanel view={view} />
        </div>
      )}

      <Evidence view={view} source={source} />

      <div className="grid items-start gap-6 md:grid-cols-2">
        {finished && <ProgressPanel view={view} />}
        <FactsPanel view={view} />
      </div>
    </div>
  );
}
