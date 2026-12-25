import {
  findBug,
  type RunStatus,
  type RunView,
  type TestOutcome,
} from '@reprolab/shared';

/** How one status is shown. Colour is never the only signal: there is always a label. */
export interface StatusLook {
  label: string;
  tone: 'neutral' | 'active' | 'good' | 'bad' | 'warn';
  /** One sentence saying what the status means. */
  meaning: string;
}

export function statusLook(status: RunStatus): StatusLook {
  switch (status) {
    case 'QUEUED':
      return { label: 'Queued', tone: 'neutral', meaning: 'Waiting for a GitHub runner.' };
    case 'RUNNING':
      return { label: 'Running', tone: 'active', meaning: 'The run is in progress.' };
    case 'SMOKE_OK':
      return { label: 'Passed', tone: 'good', meaning: 'The deployment check worked end to end.' };
    case 'REPRODUCED':
      return {
        label: 'Reproduced',
        tone: 'good',
        meaning: 'The test fails with the bug and passes without it, every time.',
      };
    case 'NOT_REPRODUCED':
      return {
        label: 'Not reproduced',
        tone: 'neutral',
        meaning: 'No test showed the reported bug.',
      };
    case 'FLAKY':
      return {
        label: 'Flaky',
        tone: 'warn',
        meaning: 'The same test gave different results on the same shop.',
      };
    case 'ERROR':
      return { label: 'Error', tone: 'bad', meaning: 'The run itself broke.' };
  }
}

export function outcomeLook(outcome: TestOutcome): { label: string; tone: StatusLook['tone'] } {
  switch (outcome) {
    case 'pass':
      return { label: 'Passed', tone: 'good' };
    case 'assertion_fail':
      return { label: 'Failed on the assertion', tone: 'bad' };
    case 'setup_fail':
      return { label: 'Broke before the assertion', tone: 'warn' };
    case 'crash':
      return { label: 'Runner crashed', tone: 'warn' };
  }
}

export interface ProgressStep {
  label: string;
  state: 'done' | 'current' | 'todo';
}

function toProgress(labels: string[], reached: number, finished: boolean): ProgressStep[] {
  return labels.map((label, index) => {
    if (index < reached) return { label, state: 'done' };
    // After the run has ended, nothing is "in progress" any more.
    if (index === reached && !finished) return { label, state: 'current' };
    return { label, state: 'todo' };
  });
}

/** The four things that happen in a deployment check, and how far we are. */
export function smokeProgress(view: RunView): ProgressStep[] {
  // How many of the four are done. The run exists, so the first always is.
  let reached = 1;
  // The API sets startedAt on the first callback it accepts from the runner.
  if (view.status === 'RUNNING' || view.startedAt !== null) reached = 2;
  if (view.steps.length > 0) reached = 3;
  const finished = view.finishedAt !== null;
  if (finished && view.status === 'SMOKE_OK') reached = 4;
  return toProgress(
    [
      'Run created, GitHub Actions asked to start',
      'Runner started and reported in',
      'Browser opened the page',
      'Result received',
    ],
    reached,
    finished,
  );
}

/** The stages of a bug-report run, and how far we are. */
export function reportProgress(view: RunView): ProgressStep[] {
  const finished = view.finishedAt !== null;
  let reached = 1;
  if (view.status === 'RUNNING' || view.startedAt !== null) reached = 2;
  if (view.plan !== null) reached = 3;
  if (view.stage === 'verifying' || view.verification !== null) reached = 4;
  if (view.verification !== null) reached = 5;
  if (finished && view.status !== 'ERROR') reached = 6;
  return toProgress(
    [
      'Run created, GitHub Actions asked to start',
      'Runner started the shop and the browser',
      'The agent read the report and made a plan',
      'The agent used the shop, one action at a time',
      'The verifier ran the test 3 times with the bug on and 3 times with it off',
      'Verdict',
    ],
    reached,
    finished,
  );
}

export function progressOf(view: RunView): ProgressStep[] {
  return view.bugId === 'smoke' ? smokeProgress(view) : reportProgress(view);
}

export function titleOf(view: Pick<RunView, 'bugId'>): string {
  return findBug(view.bugId).title;
}

/** "48 s" or "2 min 5 s". */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes === 0 ? `${String(seconds)} s` : `${String(minutes)} min ${String(seconds)} s`;
}

/** "24 Dec 2026, 10:15" in the visitor's own time zone. */
export function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
