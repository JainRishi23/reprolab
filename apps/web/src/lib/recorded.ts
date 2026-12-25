import { z } from 'zod';
import { BugIdSchema, RunStatusSchema, RunViewSchema, type RunView } from '@reprolab/shared';

/**
 * Recorded runs: real runs that were exported to static files.
 *
 * They are made by `npm run export-run`, never written by hand, and they are
 * always shown with a "Recorded" label. Because they are plain files served
 * with the site, they load even when the API is asleep or down.
 */
export const RecordedEntrySchema = z.object({
  /** Folder name under /recorded/. */
  name: z.string().regex(/^[a-z0-9-]{1,60}$/),
  bugId: BugIdSchema,
  status: RunStatusSchema,
  /** When the run happened. */
  recordedAt: z.iso.datetime(),
  llmProvider: z.string().nullable(),
  llmModel: z.string().nullable(),
});
export type RecordedEntry = z.infer<typeof RecordedEntrySchema>;

const RecordedIndexSchema = z.array(RecordedEntrySchema);

/**
 * The file must not be called index.json. The host (Vercel) treats a file
 * named "index" as the page of its folder, so opening /recorded directly
 * showed this data file and not the site.
 */
export async function loadRecordedIndex(): Promise<RecordedEntry[]> {
  const response = await fetch('/recorded/list.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error('The list of recorded runs could not be loaded.');
  return RecordedIndexSchema.parse(await response.json());
}

export async function loadRecordedRun(name: string): Promise<RunView> {
  if (!/^[a-z0-9-]{1,60}$/.test(name)) throw new Error('Unknown recording.');
  const response = await fetch(`/recorded/${name}/run.json`, { cache: 'no-cache' });
  if (!response.ok) throw new Error('That recording could not be loaded.');
  return RunViewSchema.parse(await response.json());
}

/** True when the run's "model" was the scripted stand-in used in tests. */
export function isScripted(provider: string | null | undefined): boolean {
  return provider === 'scripted';
}
