// Saves one finished run as static files under apps/web/public/recorded/.
// The web app can then replay it with no server at all.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RunViewSchema, isFinalStatus } from '../../packages/shared/dist/index.js';

export const RECORDED_DIR = fileURLToPath(new URL('../../apps/web/public/recorded', import.meta.url));

/** File names inside a recording's folder. apps/web/src/lib/source.ts reads these. */
const ARTIFACT_FILES = {
  video: 'video.webm',
  console_log: 'console.json',
  network_log: 'network.json',
};

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${String(response.status)}`);
  return Buffer.from(await response.arrayBuffer());
}

/**
 * @param {{ apiBase: string, runId: string, name?: string, outDir?: string }} options
 * @returns {Promise<{ name: string, dir: string, bytes: number, files: number }>}
 */
export async function exportRun({ apiBase, runId, name, outDir = RECORDED_DIR }) {
  const base = apiBase.replace(/\/+$/, '');
  if (!/^[a-f0-9]{24}$/.test(runId)) throw new Error('The run id must be 24 hex characters.');

  // The run is checked against the same schema the web app uses to read it.
  const view = RunViewSchema.parse(JSON.parse((await download(`${base}/api/runs/${runId}`)).toString('utf8')));
  if (!isFinalStatus(view.status)) {
    throw new Error(`Run ${runId} is still ${view.status}. Only a finished run can be recorded.`);
  }

  const folder = name ?? `${view.bugId}-${view.createdAt.slice(0, 10)}-${runId.slice(-6)}`;
  if (!/^[a-z0-9-]{1,60}$/.test(folder)) {
    throw new Error('The name may only use lowercase letters, digits and dashes.');
  }
  const dir = path.join(outDir, folder);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });

  let bytes = 0;
  let files = 0;
  const save = async (file, data) => {
    await writeFile(path.join(dir, file), data);
    bytes += data.byteLength;
    files += 1;
  };

  await save('run.json', Buffer.from(`${JSON.stringify(view, null, 2)}\n`, 'utf8'));
  for (const step of view.steps) {
    if (!step.hasScreenshot) continue;
    const file = `step-${String(step.number).padStart(2, '0')}.jpg`;
    await save(file, await download(`${base}/api/runs/${runId}/steps/${String(step.number)}/screenshot`));
  }
  for (const type of view.artifacts) {
    await save(ARTIFACT_FILES[type], await download(`${base}/api/runs/${runId}/artifacts/${type}`));
  }

  // Add it to the list the Recorded page reads, newest first. Not "index.json":
  // the host would serve a file with that name as the /recorded page itself.
  const indexFile = path.join(outDir, 'list.json');
  let index;
  try {
    index = JSON.parse(await readFile(indexFile, 'utf8'));
  } catch {
    index = [];
  }
  const entry = {
    name: folder,
    bugId: view.bugId,
    status: view.status,
    recordedAt: view.createdAt,
    llmProvider: view.llm?.provider ?? null,
    llmModel: view.llm?.model ?? null,
  };
  index = [entry, ...index.filter((item) => item.name !== folder)].sort((a, b) =>
    b.recordedAt.localeCompare(a.recordedAt),
  );
  await writeFile(indexFile, `${JSON.stringify(index, null, 2)}\n`, 'utf8');

  return { name: folder, dir, bytes, files };
}
