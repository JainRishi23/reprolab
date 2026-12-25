import { END, START, StateGraph, StateSchema } from '@langchain/langgraph';
import type { Page } from 'playwright';
import { z } from 'zod';
import {
  MAX_ACTIONS,
  PlanSchema,
  TestSpecSchema,
  TestStepSchema,
  describeAction,
  type Action,
  type Plan,
  type TestSpec,
} from '@reprolab/shared';
import { executeAction } from '../browser/executor.js';
import { takeScreenshot } from '../browser/screenshot.js';
import { trackRequests } from '../browser/settle.js';
import { takeSnapshot, type PageSnapshot } from '../browser/snapshot.js';
import { askJson, type AskJsonEvent } from '../llm/json.js';
import type { LlmProvider } from '../llm/provider.js';
import type { Trace } from '../trace/trace.js';
import { buildAssertion } from './finish.js';
import { DECIDE_SYSTEM, PLAN_SYSTEM, buildDecisionPrompt, buildPlanPrompt } from './prompts.js';
import { DecisionSchema, type AgentAction } from './schemas.js';

/**
 * The agent: a loop that reads the page, asks the model for ONE action,
 * checks it, runs it, and looks again.
 *
 *   makePlan -> observe -> decide -> act -+-> (done)
 *                  ^                      |
 *                  +----------------------+
 *
 * It is written as a LangGraph graph. Each box is a node, the arrows are
 * edges, and the state that flows between them is declared below. The graph
 * makes the loop and its one exit explicit.
 *
 * What ends the loop: the model says finish (with a usable assertion), the
 * model gives up, or the action limit is reached. The agent never decides
 * whether the bug was reproduced. It only hands a test spec to the verifier.
 */

export type AgentOutcome =
  | { kind: 'finished'; spec: TestSpec }
  | { kind: 'gave_up'; reason: string }
  | { kind: 'out_of_actions' };

export interface AgentStepEvent {
  number: number;
  /** One plain-English line: what was tried. */
  summary: string;
  /** The action in its stable form. Null when it could not be carried out. */
  action: Action | null;
  /** The model's stated reason. Empty for the automatic first step. */
  reason: string;
  observation: string;
  ok: boolean;
  /** Path of the page after the action. */
  path: string;
  /** A JPEG of the page after the action, when one could be taken. */
  screenshot: Buffer | null;
}

export interface AgentOptions {
  page: Page;
  /** The shop's address. */
  origin: string;
  provider: LlmProvider;
  /** The visitor's report. The only description of the bug the model gets. */
  reportText: string;
  trace: Trace;
  maxActions?: number;
  onPlan?: (plan: Plan) => void | Promise<void>;
  onStep?: (event: AgentStepEvent) => void | Promise<void>;
}

export interface AgentResult {
  outcome: AgentOutcome;
  plan: Plan;
  actionCount: number;
  history: string[];
}

const OutcomeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('finished'), spec: TestSpecSchema }),
  z.object({ kind: z.literal('gave_up'), reason: z.string() }),
  z.object({ kind: z.literal('out_of_actions') }),
]);

// The state that flows through the graph. Each node returns only the fields
// it changes. Everything here is plain data. The browser page is not state:
// the nodes reach it through the options they were built with.
const AgentState = new StateSchema({
  plan: PlanSchema.nullable().default(null),
  /** One line per action so far, shown to the model. */
  history: z.array(z.string()).default(() => []),
  /** The successful browser steps, in stable form. They become the test. */
  steps: z.array(TestStepSchema).default(() => []),
  actionCount: z.number().default(0),
  /** The action the model chose, waiting to be run. */
  pending: DecisionSchema.nullable().default(null),
  outcome: OutcomeSchema.nullable().default(null),
});
type State = typeof AgentState.State;
type Update = typeof AgentState.Update;

/** "click e24" becomes 'click button "Add Blue Mug to cart"' when the id is known. */
function describeAttempt(action: AgentAction, snapshot: PageSnapshot | null): string {
  const nameOf = (ref: string): string => {
    const info = snapshot?.refs.get(ref);
    if (!info) return ref;
    return info.name === null ? `${info.role} ${ref}` : `${info.role} ${JSON.stringify(info.name)}`;
  };
  switch (action.type) {
    case 'goto':
      return `open ${action.path}`;
    case 'click':
      return `click ${nameOf(action.ref)}`;
    case 'fill':
      return `type ${JSON.stringify(action.text)} into ${nameOf(action.ref)}`;
    case 'select':
      return `choose ${JSON.stringify(action.value)} in ${nameOf(action.ref)}`;
    case 'press':
      return `press ${action.key}`;
    case 'finish':
      return `finish: assert ${action.assertion.matcher} on ${nameOf(action.assertion.ref)}`;
    case 'give_up':
      return 'give up';
  }
}

const line = (number: number, summary: string, observation: string): string =>
  `${String(number)}. ${summary} -> ${observation}`.slice(0, 260);

export async function runAgent(options: AgentOptions): Promise<AgentResult> {
  const { page, origin, provider, reportText, trace } = options;
  const maxActions = Math.min(options.maxActions ?? MAX_ACTIONS, MAX_ACTIONS);
  const settle = trackRequests(page);

  // The newest snapshot. The ids in it are what the model's next action uses.
  let snapshot: PageSnapshot | null = null;

  const recordAttempt =
    (label: string) =>
    (event: AskJsonEvent): void => {
      trace.record({
        kind: event.problem === null ? 'llm_reply' : 'llm_reply_rejected',
        label,
        attempt: event.attempt,
        system: event.request.system,
        user: event.request.user,
        reply: event.responseText,
        problem: event.problem,
        promptTokens: event.promptTokens,
        completionTokens: event.completionTokens,
      });
    };

  const emitStep = async (event: Omit<AgentStepEvent, 'path' | 'screenshot'>): Promise<void> => {
    const url = new URL(page.url());
    const screenshot = await takeScreenshot(page).catch(() => null);
    trace.record({
      kind: 'step',
      number: event.number,
      summary: event.summary,
      action: event.action,
      reason: event.reason,
      observation: event.observation,
      ok: event.ok,
    });
    await options.onStep?.({ ...event, path: url.pathname + url.search, screenshot });
  };

  // ---- Nodes ---------------------------------------------------------------

  /** Step 4 of the flow: report -> steps, expected result, reported result. */
  const planNode = async (): Promise<Update> => {
    const plan = await askJson({
      provider,
      system: PLAN_SYSTEM,
      user: buildPlanPrompt(reportText),
      schema: PlanSchema,
      maxOutputTokens: 700,
      onAttempt: recordAttempt('plan'),
    });
    await options.onPlan?.(plan);

    // Every run starts on the shop's first page. This is not a choice, so
    // the model is not asked for it. It still counts as action 1.
    const first = await executeAction(
      { page, origin, snapshot: { text: '', path: '', title: '', refs: new Map(), truncated: false }, settle },
      { type: 'goto', path: '/' },
    );
    await emitStep({
      number: 1,
      summary: 'open /',
      action: first.ok ? first.step : null,
      reason: 'Every run starts on the first page of the shop.',
      observation: first.observation,
      ok: first.ok,
    });
    return {
      plan,
      actionCount: 1,
      history: [line(1, 'open /', first.observation)],
      steps: first.ok ? [first.step] : [],
    };
  };

  /** Read the page's accessibility tree. */
  const observeNode = async (): Promise<Update> => {
    snapshot = await takeSnapshot(page);
    trace.record({ kind: 'snapshot', path: snapshot.path, chars: snapshot.text.length });
    return {};
  };

  /** Ask the model for ONE action, and check it against the schema. */
  const decideNode = async (state: State): Promise<Update> => {
    if (!state.plan || !snapshot) throw new Error('decide ran before plan and observe');
    const pending = await askJson({
      provider,
      system: DECIDE_SYSTEM,
      user: buildDecisionPrompt({
        reportText,
        plan: state.plan,
        history: state.history,
        snapshotText: snapshot.text,
        path: snapshot.path,
        title: snapshot.title,
        actionCount: state.actionCount,
        maxActions,
      }),
      schema: DecisionSchema,
      maxOutputTokens: 700,
      onAttempt: recordAttempt('decide'),
    });
    return { pending };
  };

  /** Run the chosen action and note what happened. */
  const actNode = async (state: State): Promise<Update> => {
    if (!state.pending || !state.plan || !snapshot) throw new Error('act ran before decide');
    const { action, reason } = state.pending;
    const number = state.actionCount + 1;
    const summary = describeAttempt(action, snapshot);

    let outcome: AgentOutcome | null = null;
    let observation: string;
    let ok = true;
    let stored: Action | null = null;
    const steps = [...state.steps];

    if (action.type === 'give_up') {
      observation = 'The agent stopped without a test.';
      stored = { type: 'give_up' };
      outcome = { kind: 'gave_up', reason: reason === '' ? 'No reason given.' : reason };
    } else if (action.type === 'finish') {
      const built = await buildAssertion(page, snapshot, action.assertion);
      if (built.ok) {
        const spec = TestSpecSchema.parse({
          title: state.plan.expected.slice(0, 120),
          steps,
          assertion: built.assertion,
        });
        stored = { type: 'finish', assertion: built.assertion };
        observation = 'Test spec handed to the verifier.';
        outcome = { kind: 'finished', spec };
      } else {
        ok = false;
        observation = built.observation;
      }
    } else {
      const result = await executeAction({ page, origin, snapshot, settle }, action);
      ok = result.ok;
      observation = result.observation;
      if (result.ok) {
        steps.push(result.step);
        stored = result.step;
      }
    }

    // The limit is on actions tried, not on actions that worked.
    if (outcome === null && number >= maxActions) {
      outcome = { kind: 'out_of_actions' };
    }

    await emitStep({
      number,
      summary: stored ? describeAction(stored) : summary,
      action: stored,
      reason,
      observation,
      ok,
    });

    return {
      steps,
      actionCount: number,
      history: [...state.history, line(number, summary, observation)],
      pending: null,
      outcome,
    };
  };

  // ---- Graph ---------------------------------------------------------------

  const graph = new StateGraph(AgentState)
    .addNode('makePlan', planNode)
    .addNode('observe', observeNode)
    .addNode('decide', decideNode)
    .addNode('act', actNode)
    .addEdge(START, 'makePlan')
    .addEdge('makePlan', 'observe')
    .addEdge('observe', 'decide')
    .addEdge('decide', 'act')
    // The only way out of the loop is an outcome.
    .addConditionalEdges('act', (state) => (state.outcome === null ? 'observe' : END))
    .compile();

  // Each trip round the loop is three nodes. The cap sits well above
  // 20 actions x 3, and exists only as a second stop behind the action limit.
  const final = await graph.invoke({}, { recursionLimit: maxActions * 3 + 10 });

  if (!final.plan || !final.outcome) {
    throw new Error('The agent ended without an outcome.');
  }
  trace.record({ kind: 'outcome', outcome: final.outcome.kind, actions: final.actionCount });
  await trace.flush();
  return {
    outcome: final.outcome,
    plan: final.plan,
    actionCount: final.actionCount,
    history: final.history,
  };
}
