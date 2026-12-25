import type { ArtifactType } from '@reprolab/shared';
import { artifactUrl, screenshotUrl } from './api';

/**
 * Where a run's pictures and files come from.
 *
 * A live run reads them from the API. A recorded run reads them from static
 * files that ship with this site, so it works even when the API is down. The
 * page that draws a run does not need to know which one it has.
 */
export interface RunSource {
  /** True for a recorded run. The page must label it "Recorded". */
  readonly recorded: boolean;
  screenshotUrl(stepNumber: number): string;
  artifactUrl(type: ArtifactType): string;
}

export function liveSource(runId: string): RunSource {
  return {
    recorded: false,
    screenshotUrl: (stepNumber) => screenshotUrl(runId, stepNumber),
    artifactUrl: (type) => artifactUrl(runId, type),
  };
}

/** File names inside a recorded run's folder. The export script writes these. */
const RECORDED_FILES: Record<ArtifactType, string> = {
  video: 'video.webm',
  console_log: 'console.json',
  network_log: 'network.json',
};

export function recordedSource(name: string): RunSource {
  const base = `/recorded/${name}`;
  return {
    recorded: true,
    screenshotUrl: (stepNumber) => `${base}/step-${String(stepNumber).padStart(2, '0')}.jpg`,
    artifactUrl: (type) => `${base}/${RECORDED_FILES[type]}`,
  };
}
