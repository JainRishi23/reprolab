import { chromium } from 'playwright';
import { startShop } from '@reprolab/demo-shop';
import { MAX_ACTIONS, findBug, type Plan, type TestOutcome } from '@reprolab/shared';
import { collectEvidence, type Evidence } from '../browser/evidence.js';
import { guardedLaunchOptions, installOriginGuard } from '../browser/originGuard.js';
import { runAgent, type AgentStepEvent } from '../graph/agent.js';
import { LlmInvalidOutputError, LlmUnavailableError, type LlmProvider } from '../llm/provider.js';
import type { Trace } from '../trace/trace.js';
import type { Verdict } from '../verifier/decide.js';
import { verify } from '../verifier/verify.js';
import { FLAG_FOR_REPORT, type ReportId } from './bugs.js';

/**
 * One whole run for one bug report: explore with the agent, then verify.
 *
 * This file is the only place that knows both the report and the flag. It
 * starts the shop with the flag, and gives the agent only the report text
 * and the shop's address.
 */

export interface ReproduceOptions {
  reportId: ReportId;
  provider: LlmProvider;
  /** A MongoDB server for the shops. */
  mongoUri: string;
  trace: Trace;
  onStage?: (stage: 'planning' | 'exploring' | 'verifying') => void | Promise<void>;
  onPlan?: (plan: Plan) => void | Promise<void>;
  onStep?: (event: AgentStepEvent) => void | Promise<void>;
  /** A folder for the video of the agent's session. No video without it. */
  recordVideoDir?: string;
  /**
   * Called once the agent's browser is closed, before verification starts,
   * with the video and the logs of the session.
   */
  onExplored?: (evidence: Evidence) => void | Promise<void>;
}

export interface ReproduceResult {
  status: Verdict;
  /** Plain English: why this status. */
  reason: string;
  plan: Plan | null;
  actionCount: number;
  /** Present when the agent produced a test and it was run. */
  testCode: string | null;
  bugOn: TestOutcome[];
  bugOff: TestOutcome[];
  llm: { provider: string; model: string };
}

export async function reproduce(options: ReproduceOptions): Promise<ReproduceResult> {
  const { reportId, provider, mongoUri, trace } = options;
  const flag = FLAG_FOR_REPORT[reportId];
  const shopWith = (bugOn: boolean) =>
    startShop({ mongoUri, flags: new Set(bugOn && flag !== null ? [flag] : []) });

  const base = {
    plan: null as Plan | null,
    actionCount: 0,
    testCode: null as string | null,
    bugOn: [] as TestOutcome[],
    bugOff: [] as TestOutcome[],
    llm: { provider: provider.name, model: provider.model },
  };

  // ---- 1. Explore: the agent uses the shop, with the reported bug present.
  let agent;
  try {
    await options.onStage?.('planning');
    const shop = await shopWith(true);
    // The browser can reach this one shop and nothing else.
    const browser = await chromium.launch(guardedLaunchOptions(shop.origin));
    let evidence: Evidence = { videoPath: null, console: [], network: [] };
    try {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        ...(options.recordVideoDir === undefined
          ? {}
          : // A smaller picture keeps the video file small.
            { recordVideo: { dir: options.recordVideoDir, size: { width: 800, height: 450 } } }),
      });
      await installOriginGuard(context, shop.origin);
      const page = await context.newPage();
      const logs = collectEvidence(page);
      try {
        agent = await runAgent({
        page,
        origin: shop.origin,
        provider,
        // The report text is all the agent is told about the bug.
        reportText: findBug(reportId).reportText,
        trace,
        onPlan: async (plan) => {
          base.plan = plan;
          await options.onPlan?.(plan);
          await options.onStage?.('exploring');
        },
        ...(options.onStep === undefined ? {} : { onStep: options.onStep }),
        });
      } finally {
        // Closing the context is what finishes the video file.
        await context.close();
        evidence = {
          videoPath: (await page.video()?.path().catch(() => null)) ?? null,
          console: logs.console,
          network: logs.network,
        };
      }
    } finally {
      await browser.close();
      await shop.stop();
      // Evidence is useful even when the run failed. A problem while
      // handing it over must not hide the real error.
      await Promise.resolve(options.onExplored?.(evidence)).catch(() => undefined);
    }
  } catch (error) {
    await trace.flush();
    if (error instanceof LlmUnavailableError || error instanceof LlmInvalidOutputError) {
      return { ...base, status: 'ERROR', reason: error.message };
    }
    const message = error instanceof Error ? (error.message.split('\n')[0] ?? '') : 'unknown';
    return { ...base, status: 'ERROR', reason: `The run broke: ${message.slice(0, 200)}` };
  }

  base.plan = agent.plan;
  base.actionCount = agent.actionCount;

  // ---- 2. No test, no reproduction. The agent's opinion counts for nothing
  //         more than that.
  if (agent.outcome.kind === 'gave_up') {
    return {
      ...base,
      status: 'NOT_REPRODUCED',
      reason: `The agent stopped without a test: ${agent.outcome.reason}`.slice(0, 500),
    };
  }
  if (agent.outcome.kind === 'out_of_actions') {
    return {
      ...base,
      status: 'NOT_REPRODUCED',
      reason: `The agent used all ${String(MAX_ACTIONS)} actions without producing a test.`,
    };
  }

  // ---- 3. Verify: real test runs decide. No AI from here on.
  await options.onStage?.('verifying');
  const verdict = await verify({
    spec: agent.outcome.spec,
    startShop: shopWith,
    // With no flag, "bug on" and "bug off" are the same healthy shop.
    sameEnvironment: flag === null,
  });
  trace.record({
    kind: 'verdict',
    status: verdict.status,
    reason: verdict.reason,
    bugOn: verdict.bugOn,
    bugOff: verdict.bugOff,
    details: verdict.details,
  });
  await trace.flush();

  return {
    ...base,
    status: verdict.status,
    reason: verdict.reason,
    testCode: verdict.testCode,
    bugOn: verdict.bugOn,
    bugOff: verdict.bugOff,
  };
}
