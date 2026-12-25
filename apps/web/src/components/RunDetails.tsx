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
  type StatusLook,
} from '../lib/runText';
import type { RunSource } from '../lib/source';
import { CARD, H2, LINK, MUTED, QUIET_BUTTON } from '../lib/ui';

const TONE: Record<StatusLook['tone'], string> = {
  neutral: 'bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200',
  active: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  good: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  bad: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
  warn: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
};

export function Badge({ tone, children }: { tone: StatusLook['tone']; children: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium ${TONE[tone]}`}
    >
      {tone === 'active' && (
        <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-current" />
      )}
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: RunView['status'] }) {
  const look = statusLook(status);
  return <Badge tone={look.tone}>{look.label}</Badge>;
}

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
    <span className={`text-sm ${MUTED}`}>
      {running ? 'Elapsed' : 'Took'} {formatDuration(end - Date.parse(view.createdAt))}
    </span>
  );
}

const MARKS = { done: '✓', current: '●', todo: '○' } as const;
const MARK_WORDS = { done: 'Done', current: 'In progress', todo: 'Not started' } as const;

function Progress({ view }: { view: RunView }) {
  return (
    <ol className="space-y-2">
      {progressOf(view).map((item) => (
        <li key={item.label} className="flex items-start gap-3 text-sm">
          <span
            aria-hidden="true"
            className={
              item.state === 'done'
                ? 'text-emerald-700 dark:text-emerald-400'
                : item.state === 'current'
                  ? 'animate-pulse text-sky-700 dark:text-sky-400'
                  : 'text-zinc-400 dark:text-zinc-600'
            }
          >
            {MARKS[item.state]}
          </span>
          <span className={item.state === 'todo' ? 'text-zinc-500' : ''}>
            <span className="sr-only">{MARK_WORDS[item.state]}: </span>
            {item.label}
          </span>
        </li>
      ))}
    </ol>
  );
}

function PlanCard({ view }: { view: RunView }) {
  if (view.bugId === 'smoke') return null;
  return (
    <section aria-labelledby="plan-heading" className={CARD}>
      <h2 id="plan-heading" className={H2}>
        The agent&apos;s plan
      </h2>
      {view.plan === null ? (
        <p className={`mt-2 text-sm ${MUTED}`}>
          {isFinalStatus(view.status)
            ? 'The run ended before the agent made a plan.'
            : 'Waiting for the agent to read the report…'}
        </p>
      ) : (
        <>
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
            {view.plan.steps.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-4">
            <dt className="font-medium">Expected</dt>
            <dd>{view.plan.expected}</dd>
            <dt className="font-medium">Reported</dt>
            <dd>{view.plan.reported}</dd>
          </dl>
        </>
      )}
    </section>
  );
}

function StepCard({ step, source }: { step: StepView; source: RunSource }) {
  return (
    <li className="overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
      <div className="space-y-2 p-4">
        <p className="font-mono text-sm">
          <span className="text-zinc-500">Step {step.number}</span>{' '}
          <span
            className={`font-semibold break-words ${
              step.ok
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {step.action ? describeAction(step.action) : step.summary}
          </span>
          {!step.ok && (
            <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">
              did not work
            </span>
          )}
        </p>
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
      {step.hasScreenshot && (
        <img
          src={source.screenshotUrl(step.number)}
          alt={`The page after step ${String(step.number)}`}
          width={1280}
          height={720}
          loading="lazy"
          className="h-auto w-full border-t border-zinc-200 dark:border-zinc-800"
        />
      )}
    </li>
  );
}

function Timeline({ view, source }: { view: RunView; source: RunSource }) {
  return (
    <section aria-labelledby="timeline-heading" className={CARD}>
      <h2 id="timeline-heading" className={H2}>
        Timeline
      </h2>
      {view.steps.length === 0 ? (
        <p className={`mt-2 text-sm ${MUTED}`}>
          {isFinalStatus(view.status)
            ? 'No steps were recorded for this run.'
            : 'No steps yet. They appear here as the browser acts.'}
        </p>
      ) : (
        <ol className="mt-3 space-y-4">
          {view.steps.map((step) => (
            <StepCard key={step.number} step={step} source={source} />
          ))}
        </ol>
      )}
    </section>
  );
}

function OutcomeRow({ label, outcomes }: { label: string; outcomes: readonly TestOutcome[] }) {
  return (
    <div>
      <dt className="text-sm font-medium">{label}</dt>
      <dd className="mt-1 flex flex-wrap gap-2">
        {outcomes.length === 0 ? (
          <span className={`text-sm ${MUTED}`}>Not run</span>
        ) : (
          outcomes.map((outcome, index) => {
            const look = outcomeLook(outcome);
            return (
              <Badge key={index} tone={look.tone}>
                {`Run ${String(index + 1)}: ${look.label}`}
              </Badge>
            );
          })
        )}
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
    <div className="mt-3 overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
      <div className="flex items-center justify-between gap-3 border-b border-zinc-200 bg-zinc-100 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950">
        <span className="font-mono text-xs text-zinc-600 dark:text-zinc-400">repro.spec.ts</span>
        <button type="button" onClick={() => void copy()} className={QUIET_BUTTON}>
          <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      {/* tabIndex makes the scrolling area reachable by keyboard. */}
      <pre
        tabIndex={0}
        aria-label="Generated Playwright test"
        className="max-h-[32rem] overflow-auto bg-white p-4 text-xs leading-relaxed dark:bg-zinc-900"
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}

function Verdict({ view }: { view: RunView }) {
  if (view.bugId === 'smoke' || !isFinalStatus(view.status)) return null;
  const look = statusLook(view.status);
  return (
    <section aria-labelledby="verdict-heading" className={CARD}>
      <h2 id="verdict-heading" className={H2}>
        Verdict
      </h2>
      <p className="mt-3 flex flex-wrap items-center gap-3">
        <StatusBadge status={view.status} />
        <span className="text-sm">{look.meaning}</span>
      </p>
      {view.failureReason !== null && <p className="mt-3 text-sm">{view.failureReason}</p>}

      {view.verification !== null && (
        <>
          <p className={`mt-4 text-sm ${MUTED}`}>
            The verdict comes from running the test below, not from the AI. A fresh shop was
            started for every run.
          </p>
          <dl className="mt-3 space-y-3">
            <OutcomeRow label="With the bug switched on" outcomes={view.verification.bugOn} />
            <OutcomeRow label="With the bug switched off" outcomes={view.verification.bugOff} />
          </dl>
          {view.verification.testCode !== null && (
            <>
              <h3 className="mt-5 font-semibold">The generated test</h3>
              <p className={`mt-1 text-sm ${MUTED}`}>
                Written by a fixed template from the agent&apos;s steps. The AI did not write this
                code.
              </p>
              <CodeBlock code={view.verification.testCode} />
            </>
          )}
        </>
      )}
    </section>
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
    <ul className="space-y-1 font-mono text-xs">
      {log.items.map((entry, index) => (
        <li key={index} className="break-words">
          <span
            className={
              entry.level === 'error'
                ? 'font-semibold text-red-700 dark:text-red-400'
                : 'font-semibold text-amber-700 dark:text-amber-400'
            }
          >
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
      <table className="w-full text-left font-mono text-xs">
        <caption className="sr-only">Calls the page made to the shop&apos;s API</caption>
        <thead className={MUTED}>
          <tr>
            <th scope="col" className="py-1 pr-4 font-medium">
              Method
            </th>
            <th scope="col" className="py-1 pr-4 font-medium">
              Path
            </th>
            <th scope="col" className="py-1 font-medium">
              Status
            </th>
          </tr>
        </thead>
        <tbody>
          {log.items.map((entry, index) => (
            <tr key={index} className="border-t border-zinc-100 dark:border-zinc-800">
              <td className="py-1 pr-4">{entry.method}</td>
              <td className="py-1 pr-4 break-all">{entry.path}</td>
              <td
                className={`py-1 ${
                  entry.status === null || entry.status >= 400
                    ? 'font-semibold text-red-700 dark:text-red-400'
                    : ''
                }`}
              >
                {entry.status ?? 'failed'}
              </td>
            </tr>
          ))}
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
    <section aria-labelledby="evidence-heading" className={CARD}>
      <h2 id="evidence-heading" className={H2}>
        Evidence from the browser
      </h2>
      <div className="mt-3 space-y-5">
        <div>
          <h3 className="font-semibold">Video</h3>
          {has('video') ? (
            <video
              controls
              preload="metadata"
              src={source.artifactUrl('video')}
              className="mt-2 w-full rounded-lg border border-zinc-200 dark:border-zinc-800"
            >
              {/* The video has no sound, so there is nothing to caption. */}
            </video>
          ) : (
            <p className={`mt-1 text-sm ${MUTED}`}>{missing}</p>
          )}
        </div>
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
    </section>
  );
}

export interface RunDetailsProps {
  view: RunView;
  source: RunSource;
  /** Shown for a live run: "Live stream" or "Checking every 3 seconds". */
  liveNote?: string | null;
}

/** Everything about one run. Used for live runs and for recorded ones. */
export function RunDetails({ view, source, liveNote }: RunDetailsProps) {
  const bug = findBug(view.bugId);
  const scripted = isScripted(view.llm?.provider);

  return (
    <div className="space-y-6">
      <header className="space-y-3">
        {source.recorded && (
          <p className="inline-block rounded-md border border-amber-400 bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
            Recorded run from {formatWhen(view.createdAt)}. This is a replay, not a live run.
          </p>
        )}
        <h1 id="page-title" tabIndex={-1} className="text-2xl font-semibold tracking-tight sm:text-3xl">
          {titleOf(view)}
        </h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {/* Screen readers hear each status change. */}
          <div role="status" aria-live="polite">
            <StatusBadge status={view.status} />
          </div>
          <Elapsed view={view} />
          {liveNote != null && <span className={`text-sm ${MUTED}`}>{liveNote}</span>}
          {view.githubRunUrl !== null && (
            <a href={view.githubRunUrl} target="_blank" rel="noreferrer" className={`text-sm ${LINK}`}>
              View the GitHub Actions log
            </a>
          )}
        </div>
        <p className="font-mono text-xs text-zinc-500">
          Run {view.id}
          {view.llm !== null && ` · model: ${view.llm.provider} / ${view.llm.model}`}
        </p>
        {scripted && (
          <p
            role="note"
            className="rounded-md border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
          >
            <strong>No AI was used in this run.</strong> The actions were chosen by a fixed script
            that stands in for the AI model in tests. The browser, the shop, the generated test and
            the verification are real.
          </p>
        )}
      </header>

      <section aria-labelledby="report-heading" className={CARD}>
        <h2 id="report-heading" className={H2}>
          {bug.kind === 'check' ? 'What this does' : 'The bug report'}
        </h2>
        <p className="mt-2 text-sm">{bug.reportText}</p>
      </section>

      <section aria-labelledby="progress-heading" className={CARD}>
        <h2 id="progress-heading" className={H2}>
          Progress
        </h2>
        <div className="mt-3">
          <Progress view={view} />
        </div>
        {view.status === 'QUEUED' && (
          <p className={`mt-3 text-sm ${MUTED}`}>
            GitHub needs a moment to hand out a machine and install the browser. The first step
            usually arrives in about a minute.
          </p>
        )}
        {view.bugId === 'smoke' && view.failureReason !== null && (
          <p
            role="alert"
            className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
          >
            {view.failureReason}
          </p>
        )}
      </section>

      <Verdict view={view} />
      <PlanCard view={view} />
      <Timeline view={view} source={source} />
      <Evidence view={view} source={source} />
    </div>
  );
}
