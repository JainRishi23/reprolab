import type { Plan } from '@reprolab/shared';
import { PLAN_SYSTEM } from '../graph/prompts.js';
import type { Decision } from '../graph/schemas.js';
import type { Script } from '../llm/scripted.js';

/**
 * Helpers for writing a scripted stand-in for the model in tests.
 *
 * A script cannot know element ids in advance: they are made fresh for every
 * snapshot. So, like a real model, it reads them out of the prompt.
 */

/** The page snapshot part of a decision prompt. */
export function snapshotOf(prompt: string): string {
  const start = prompt.indexOf('<<<SNAPSHOT\n');
  const end = prompt.lastIndexOf('\nSNAPSHOT>>>');
  if (start === -1 || end === -1) throw new Error('The prompt has no snapshot section.');
  return prompt.slice(start + '<<<SNAPSHOT\n'.length, end);
}

const REF = /\[ref=([a-z]*\d+)\]/;

/** The id of the element whose snapshot line contains `needle`, e.g. 'button "Search"'. */
export function ref(prompt: string, needle: string): string {
  const found = snapshotOf(prompt)
    .split('\n')
    .find((line) => line.includes(needle) && REF.test(line));
  const id = found === undefined ? undefined : REF.exec(found)?.[1];
  if (id === undefined) {
    throw new Error(`No element matching ${JSON.stringify(needle)} in:\n${snapshotOf(prompt)}`);
  }
  return id;
}

/** The id of the value next to a label in a summary, e.g. valueRef(prompt, 'Total'). */
export function valueRef(prompt: string, label: string): string {
  const lines = snapshotOf(prompt).split('\n');
  const at = lines.findIndex((line) => new RegExp(`- term \\[ref=\\w+\\]: ${label}$`).test(line));
  const id = at === -1 ? undefined : REF.exec(lines[at + 1] ?? '')?.[1];
  if (id === undefined) throw new Error(`No value for ${JSON.stringify(label)} in the snapshot.`);
  return id;
}

export type Turn = (prompt: string) => Decision | string;

export const DEFAULT_PLAN: Plan = {
  steps: ['Follow the report.'],
  expected: 'The shop shows the correct result.',
  reported: 'The shop shows the wrong result.',
};

/**
 * A script that answers the plan request with `plan`, then plays `turns` in
 * order, one per decision. A turn may return a decision or raw text (to
 * simulate a model that writes nonsense). After the last turn it repeats it.
 */
export function playTurns(turns: Turn[], plan: Plan = DEFAULT_PLAN): Script {
  let next = 0;
  return (request) => {
    if (request.system === PLAN_SYSTEM) return JSON.stringify(plan);
    const turn = turns[Math.min(next, turns.length - 1)];
    next += 1;
    if (!turn) throw new Error('The script has no turns.');
    const answer = turn(request.user);
    return typeof answer === 'string' ? answer : JSON.stringify(answer);
  };
}

/** Shorthand for a decision. */
export const act = (action: Decision['action'], reason = 'scripted'): Decision => ({ reason, action });
