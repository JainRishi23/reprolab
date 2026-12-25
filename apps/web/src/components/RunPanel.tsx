import { useEffect, useState } from 'react';
import type { RunView } from '@reprolab/shared';
import type { RunState } from '../hooks/useRun';
import { screenshotUrl } from '../lib/api';
import { formatDuration, smokeProgress, statusLook, type StatusLook } from '../lib/runText';

const TONE_CLASSES: Record<StatusLook['tone'], string> = {
  neutral: 'bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200',
  active: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  good: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  bad: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
  warn: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
};

function StatusBadge({ view }: { view: RunView }) {
  const look = statusLook(view.status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium ${TONE_CLASSES[look.tone]}`}
    >
      {look.tone === 'active' && (
        <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-current" />
      )}
      {look.label}
    </span>
  );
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
  const start = Date.parse(view.createdAt);
  const end = view.finishedAt === null ? now : Date.parse(view.finishedAt);
  return (
    <span className="text-sm text-zinc-600 dark:text-zinc-400">
      {running ? 'Elapsed' : 'Took'} {formatDuration(end - start)}
    </span>
  );
}

const MARKS = { done: '✓', current: '●', todo: '○' } as const;
const MARK_WORDS = { done: 'Done', current: 'In progress', todo: 'Not started' } as const;

function Progress({ view }: { view: RunView }) {
  return (
    <ol className="space-y-2">
      {smokeProgress(view).map((item) => (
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
          <span className={item.state === 'todo' ? 'text-zinc-500 dark:text-zinc-500' : ''}>
            <span className="sr-only">{MARK_WORDS[item.state]}: </span>
            {item.label}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Steps({ view }: { view: RunView }) {
  if (view.steps.length === 0) return null;
  return (
    <ol className="space-y-4">
      {view.steps.map((step) => (
        <li
          key={step.number}
          className="overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800"
        >
          <div className="space-y-1 p-4">
            <p className="font-mono text-sm">
              <span className="text-zinc-500">Step {step.number}</span>{' '}
              <span className="font-semibold">{step.action.type}</span>{' '}
              <span className="break-all text-emerald-700 dark:text-emerald-400">
                {step.action.path}
              </span>
            </p>
            <p className="text-sm">{step.observation}</p>
          </div>
          {step.hasScreenshot && (
            <img
              src={screenshotUrl(view.id, step.number)}
              alt={`Screenshot taken by the browser on the GitHub runner at step ${String(step.number)}`}
              width={1280}
              height={720}
              className="h-auto w-full border-t border-zinc-200 dark:border-zinc-800"
            />
          )}
        </li>
      ))}
    </ol>
  );
}

export function RunPanel({ state, runId }: { state: RunState; runId: string }) {
  const { view, transport, connected } = state;

  if (!view) {
    return (
      <section aria-label="Run" className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
        <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
          Loading run <span className="font-mono">{runId}</span>…
        </p>
      </section>
    );
  }

  const live = view.finishedAt === null;

  return (
    <section
      aria-label="Run"
      className="space-y-5 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900"
    >
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* Screen readers hear each status change. */}
        <div role="status" aria-live="polite">
          <StatusBadge view={view} />
        </div>
        <Elapsed view={view} />
        {live && (
          <span className="text-sm text-zinc-600 dark:text-zinc-400">
            {transport === 'stream' ? 'Live stream' : 'Checking every 3 seconds'}
            {!connected && ' (reconnecting…)'}
          </span>
        )}
        {view.githubRunUrl !== null && (
          <a
            href={view.githubRunUrl}
            target="_blank"
            rel="noreferrer"
            className="text-sm font-medium text-emerald-700 underline underline-offset-2 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
          >
            View the GitHub Actions log
          </a>
        )}
      </header>

      <p className="font-mono text-xs text-zinc-500">Run {view.id}</p>

      <Progress view={view} />

      {live && view.status === 'QUEUED' && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          GitHub needs a moment to hand out a machine and install the browser. The first screenshot
          usually arrives in about a minute.
        </p>
      )}

      {view.failureReason !== null && (
        <p
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          {view.failureReason}
        </p>
      )}

      <Steps view={view} />
    </section>
  );
}
