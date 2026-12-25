import { z } from 'zod';

/**
 * The fixed list of things a visitor may ask ReproLab to run.
 *
 * Visitors send one of these ids and nothing else. There is no field for a
 * URL, a repo, code or free text, so there is nothing to inject.
 *
 * Stage 1 has only the deployment check. The planted bugs arrive in Stage 2.
 */
export const BUG_IDS = ['smoke'] as const;

export const BugIdSchema = z.enum(BUG_IDS);
export type BugId = z.infer<typeof BugIdSchema>;

export interface Bug {
  readonly id: BugId;
  readonly title: string;
  /** The plain-English report. This is the only text the agent is given. */
  readonly reportText: string;
}

export const BUG_CATALOG: readonly Bug[] = [
  {
    id: 'smoke',
    title: 'Deployment check',
    reportText:
      'Open a simple page in a real browser on a GitHub Actions runner and send back a screenshot. No AI is used.',
  },
];
