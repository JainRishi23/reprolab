import type { RunStatus, RunView } from '@reprolab/shared';

/** How one status is shown. Colour is never the only signal: there is always a label. */
export interface StatusLook {
  label: string;
  tone: 'neutral' | 'active' | 'good' | 'bad' | 'warn';
}

export function statusLook(status: RunStatus): StatusLook {
  switch (status) {
    case 'QUEUED':
      return { label: 'Queued', tone: 'neutral' };
    case 'RUNNING':
      return { label: 'Running', tone: 'active' };
    case 'SMOKE_OK':
      return { label: 'Passed', tone: 'good' };
    case 'REPRODUCED':
      return { label: 'Reproduced', tone: 'good' };
    case 'NOT_REPRODUCED':
      return { label: 'Not reproduced', tone: 'neutral' };
    case 'FLAKY':
      return { label: 'Flaky', tone: 'warn' };
    case 'ERROR':
      return { label: 'Error', tone: 'bad' };
  }
}

export interface ProgressStep {
  label: string;
  state: 'done' | 'current' | 'todo';
}

/** The four things that happen in a deployment check, and how far we are. */
export function smokeProgress(view: RunView): ProgressStep[] {
  const labels = [
    'Run created, GitHub Actions asked to start',
    'Runner started and reported in',
    'Browser opened the page',
    'Result received',
  ];
  // How many of the four are done. The run exists, so the first always is.
  let reached = 1;
  // The API sets startedAt on the first callback it accepts from the runner.
  if (view.status === 'RUNNING' || view.startedAt !== null) reached = 2;
  if (view.steps.length > 0) reached = 3;
  const finished = view.finishedAt !== null;
  if (finished && view.status === 'SMOKE_OK') reached = 4;

  return labels.map((label, index) => {
    if (index < reached) return { label, state: 'done' };
    // After a failure nothing is "in progress" any more.
    if (index === reached && !finished) return { label, state: 'current' };
    return { label, state: 'todo' };
  });
}

/** "48 s" or "2 min 5 s". */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes === 0 ? `${String(seconds)} s` : `${String(minutes)} min ${String(seconds)} s`;
}
