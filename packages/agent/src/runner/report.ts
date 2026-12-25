import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { MAX_LOG_BYTES, MAX_VIDEO_BYTES, type ArtifactType } from '@reprolab/shared';
import type { Evidence } from '../browser/evidence.js';
import type { LlmProvider } from '../llm/provider.js';
import { createFileTrace } from '../trace/trace.js';
import type { ReportId } from './bugs.js';
import type { CallbackClient } from './callback.js';
import { reproduce, type ReproduceResult } from './reproduce.js';

/**
 * Runs one bug report on the GitHub runner and reports everything back to
 * the API as signed callbacks: each stage, the plan, every step with its
 * screenshot, the video and logs, and at the end the verifier's verdict.
 */
export interface RunReportOptions {
  runId: string;
  reportId: ReportId;
  client: CallbackClient;
  provider: LlmProvider;
  mongoUri: string;
  /** A folder for this run's trace and video. */
  workDir: string;
  log?: (line: string) => void;
}

/** A list as JSON, with entries dropped from the end until it fits. */
export function fitJson(entries: readonly unknown[], maxBytes: number): Buffer {
  let kept = entries.length;
  for (;;) {
    const data = Buffer.from(JSON.stringify(entries.slice(0, kept)), 'utf8');
    if (data.byteLength <= maxBytes || kept === 0) return data;
    kept = Math.floor(kept / 2);
  }
}

export async function runReport(options: RunReportOptions): Promise<ReproduceResult> {
  const { runId, reportId, client, provider, mongoUri, workDir } = options;
  const log =
    options.log ??
    ((line: string): void => {
      console.log(line);
    });
  const trace = createFileTrace(workDir);

  /** A missing video or log must not fail the run. */
  const upload = async (artifactType: ArtifactType, data: Buffer): Promise<void> => {
    try {
      await client.sendArtifact({ runId, artifactType, data: data.toString('base64') });
    } catch (error) {
      log(`Could not upload ${artifactType}: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  };

  const onExplored = async (evidence: Evidence): Promise<void> => {
    if (evidence.videoPath !== null) {
      const video = await readFile(evidence.videoPath).catch(() => null);
      if (video && video.byteLength <= MAX_VIDEO_BYTES) {
        await upload('video', video);
      } else if (video) {
        log(`The video is ${String(video.byteLength)} bytes, over the limit. It was not uploaded.`);
      }
    }
    await upload('console_log', fitJson(evidence.console, MAX_LOG_BYTES));
    await upload('network_log', fitJson(evidence.network, MAX_LOG_BYTES));
  };

  const result = await reproduce({
    reportId,
    provider,
    mongoUri,
    trace,
    recordVideoDir: path.join(workDir, 'video'),
    onStage: (stage) => client.send({ type: 'stage', runId, stage }),
    onPlan: (plan) =>
      client.send({
        type: 'plan',
        runId,
        plan,
        llmProvider: provider.name,
        llmModel: provider.model,
      }),
    onStep: (step) => {
      log(`  ${String(step.number).padStart(2)}. ${step.ok ? ' ' : 'x'} ${step.summary}`);
      return client.send({
        type: 'step',
        runId,
        number: step.number,
        summary: step.summary.slice(0, 300),
        action: step.action,
        ok: step.ok,
        reason: step.reason.slice(0, 400),
        observation: step.observation.slice(0, 1000),
        url: step.path.slice(0, 500),
        ...(step.screenshot === null ? {} : { screenshot: step.screenshot.toString('base64') }),
      });
    },
    onExplored,
  });

  log(`Verdict: ${result.status}. ${result.reason}`);
  await client.send({
    type: 'result',
    runId,
    status: result.status,
    failureReason: result.reason.slice(0, 500),
    ...(result.bugOn.length === 0 ? {} : { bugOn: result.bugOn, bugOff: result.bugOff }),
    ...(result.testCode === null ? {} : { testCode: result.testCode }),
  });
  return result;
}
