import { useEffect, useState } from 'react';
import {
  ConsoleEntrySchema,
  NetworkEntrySchema,
  describeAction,
  findBug,
  isFinalStatus,
  type ConsoleEntry,
  type NetworkEntry,
  type RunView,
  type StepView,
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
import { CheckIcon, CopyIcon, ExternalIcon } from './icons';
import {
  Badge,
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

function StepItem({ step, source }: { step: StepView; source: RunSource }) {
  return (
    <li className="grid gap-x-6 gap-y-3 border-t border-line py-5 first:border-0 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="flex gap-3">
        <span
          aria-hidden="true"
          className="flex size-[1.6875rem] shrink-0 items-center justify-center rounded-full bg-sunken text-xs font-semibold tabular-nums"
        >
          {step.number}
        </span>
        <div className="min-w-0 space-y-2 pt-0.5">
          <p className="font-semibold break-words">
            <span className="sr-only">Step {step.number}: </span>
            {step.action ? describeAction(step.action) : step.summary}
          </p>
          {!step.ok && (
            <p>
              <Badge tone="warn">Did not work</Badge>
            </p>
          )}
          {step.reason !== '' && (
            <p className="text-sm">
              <span className={`font-medium ${MUTED}`}>Why: </span>
              {step.reason}
            </p>
          )}
          {step.observation !== '' && (
            <p className="text-sm">
              <span className={`font-medium ${MUTED}`}>Result: </span>
              {step.observation}
            </p>
          )}
        </div>
      </div>
      {step.hasScreenshot && (
        <img
          src={source.screenshotUrl(step.number)}
          alt={`The page after step ${String(step.number)}`}
          width={1280}
          height={720}
          loading="lazy"
          className="h-auto w-full rounded-control border border-line bg-sunken"
        />
      )}
    </li>
  );
}

function Timeline({ view, source }: { view: RunView; source: RunSource }) {
  return (
    <Panel labelledBy="timeline-heading">
      <PanelHeading id="timeline-heading">Timeline</PanelHeading>
      {view.steps.length === 0 ? (
        <p className={`mt-2 text-sm ${MUTED}`}>
          {isFinalStatus(view.status)
            ? 'No steps were recorded for this run.'
            : 'No steps yet. They appear here as the browser acts.'}
        </p>
      ) : (
        <ol className="mt-5">
          {view.steps.map((step) => (
            <StepItem key={step.number} step={step} source={source} />
          ))}
        </ol>
      )}
    </Panel>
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
      <div className="flex items-center justify-between gap-3 border-b border-line bg-surface py-1 pr-1 pl-4">
        <span translate="no" className="font-mono text-xs text-ink-2">
          repro.spec.ts
        </span>
        <button type="button" onClick={() => void copy()} className={buttonClass('secondary')}>
          {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
          <span aria-live="polite">{copied ? 'Copied' : 'Copy the test'}</span>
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

const TONE_TEXT: Record<Tone, string> = {
  good: 'text-good',
  bad: 'text-bad',
  warn: 'text-warn',
  active: 'text-brand',
  neutral: 'text-ink',
};

/** The result of a finished run. For a bug report, the proof grid leads. */
function Verdict({ view }: { view: RunView }) {
  const look = statusLook(view.status);
  const isCheck = view.bugId === 'smoke';
  return (
    <Panel labelledBy="verdict-heading">
      <PanelHeading id="verdict-heading">{isCheck ? 'Result' : 'Verdict'}</PanelHeading>

      <div className="mt-4 flex flex-wrap items-center gap-x-10 gap-y-6">
        {view.verification !== null && (
          <ProofGrid bugOn={view.verification.bugOn} bugOff={view.verification.bugOff} />
        )}
        <div className="min-w-0 flex-1 basis-64 space-y-2">
          <p className={`text-3xl font-semibold tracking-tight ${TONE_TEXT[look.tone]}`}>
            {look.label}
          </p>
          <p className={MEASURE}>{look.meaning}</p>
          {view.failureReason !== null && (
            <p className={`text-sm ${MUTED} ${MEASURE}`}>{view.failureReason}</p>
          )}
        </div>
      </div>

      {view.verification !== null && (
        <>
          <p className={`mt-6 border-t border-line pt-4 text-sm ${MUTED} ${MEASURE}`}>
            The verdict comes from running the test below, not from the AI. A fresh shop was
            started for every run.
          </p>
          {/* A clean result needs no legend. A mixed one lists each run in words. */}
          {!isCleanProof(view.verification.bugOn, view.verification.bugOff) && (
            <dl className="mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-2">
              <OutcomeList label="With the bug switched on" outcomes={view.verification.bugOn} />
              <OutcomeList label="With the bug switched off" outcomes={view.verification.bugOff} />
            </dl>
          )}
          {view.verification.testCode !== null && (
            <>
              <h3 className="mt-6 font-semibold">The generated test</h3>
              <p className={`mt-1 text-sm ${MUTED} ${MEASURE}`}>
                Written by a fixed template from the agent&apos;s steps. The AI did not write this
                code.
              </p>
              <CodeBlock code={view.verification.testCode} />
            </>
          )}
        </>
      )}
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
    <Panel labelledBy="evidence-heading">
      <PanelHeading id="evidence-heading">Evidence from the browser</PanelHeading>
      <div className="mt-4 space-y-6">
        <div>
          <h3 className="font-semibold">Video</h3>
          {has('video') ? (
            <video
              controls
              preload="metadata"
              width={1280}
              height={720}
              src={source.artifactUrl('video')}
              className="mt-2 aspect-video h-auto w-full rounded-control border border-line bg-sunken"
            >
              {/* The video has no sound, so there is nothing to caption. */}
            </video>
          ) : (
            <p className={`mt-1 text-sm ${MUTED}`}>{missing}</p>
          )}
        </div>
        <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
          <div>
            <h3 className="font-semibold">Console errors</h3>
            <div className="mt-2">
              {has('console_log') ? (
                <ConsoleLog url={source.artifactUrl('console_log')} />
              ) : (
                <p className={`text-sm ${MUTED}`}>{missing}</p>
              )}
            </div>
          </div>
          <div>
            <h3 className="font-semibold">Network calls</h3>
            <div className="mt-2">
              {has('network_log') ? (
                <NetworkLog url={source.artifactUrl('network_log')} />
              ) : (
                <p className={`text-sm ${MUTED}`}>{missing}</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </Panel>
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
 * On a wide screen there are two columns: what happened (left) and what the
 * run was about (right). On a phone it is one column, in this order: the
 * result or the progress, then the report and plan, then the long timeline.
 * The page's markup is in that same order, so the keyboard follows it too.
 */
export function RunDetails({ view, source, liveNote }: RunDetailsProps) {
  const bug = findBug(view.bugId);
  const scripted = isScripted(view.llm?.provider);
  const finished = isFinalStatus(view.status);

  return (
    <div className="space-y-6 sm:space-y-8">
      <header className="space-y-4">
        {source.recorded && (
          <Callout tone="warn" role="note">
            <p>
              <strong>Recorded run</strong> from {formatWhen(view.createdAt)}. This is a replay,
              not a live run.
            </p>
          </Callout>
        )}
        <h1
          id="page-title"
          tabIndex={-1}
          className="max-w-[28ch] text-3xl font-semibold tracking-tight sm:text-4xl"
        >
          {titleOf(view)}
        </h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {/* Screen readers hear each status change. */}
          <div role="status" aria-live="polite">
            <StatusBadge status={view.status} />
          </div>
          <Elapsed view={view} />
          {liveNote != null && <span className={`text-sm ${MUTED}`}>{liveNote}</span>}
        </div>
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

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:grid-rows-[auto_1fr] lg:gap-8">
        {/* 1. The result when the run is over, the progress while it is going. */}
        <div className="min-w-0">
          {finished ? <Verdict view={view} /> : <ProgressPanel view={view} />}
        </div>

        {/* 2. What the run was about. A side column on a wide screen. */}
        <aside aria-label="About this run" className="min-w-0 space-y-6 lg:row-span-2">
          <Panel labelledBy="report-heading">
            <PanelHeading id="report-heading">
              {bug.kind === 'check' ? 'What this does' : 'The bug report'}
            </PanelHeading>
            {bug.kind === 'check' ? (
              <p className="mt-2 text-sm">{bug.reportText}</p>
            ) : (
              <blockquote className="mt-2 text-sm">&ldquo;{bug.reportText}&rdquo;</blockquote>
            )}
          </Panel>
          {finished && <ProgressPanel view={view} />}
          <PlanPanel view={view} />
          <FactsPanel view={view} />
        </aside>

        {/* 3. The long parts: every step with its screenshot, then the evidence. */}
        <div className="min-w-0 space-y-6 lg:space-y-8">
          <Timeline view={view} source={source} />
          <Evidence view={view} source={source} />
        </div>
      </div>
    </div>
  );
}
