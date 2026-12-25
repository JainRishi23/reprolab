import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A one-page website for the Stage 1 deployment check.
 *
 * It stands in for the demo shop, which arrives in Stage 2. It runs on the
 * runner's own localhost, so even the deployment check never opens a page on
 * the public internet.
 *
 * The page shows the run id and the time. That makes every screenshot unique,
 * which proves it was taken for this run and is not a stored picture.
 */

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function renderSmokePage(runId: string, time: Date): string {
  const id = escapeHtml(runId);
  const when = escapeHtml(time.toISOString());
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>ReproLab deployment check</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center;
         font-family: system-ui, sans-serif; background: #0b1220; color: #e5e7eb; }
  main { padding: 48px 56px; border: 1px solid #334155; border-radius: 16px;
         background: #111827; max-width: 760px; }
  h1 { margin: 0 0 8px; font-size: 40px; }
  p { margin: 0 0 28px; font-size: 20px; color: #94a3b8; }
  dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 12px 24px; font-size: 20px; }
  dt { color: #94a3b8; }
  dd { margin: 0; font-family: ui-monospace, Consolas, monospace; color: #34d399; }
</style>
</head>
<body>
<main>
  <h1>ReproLab deployment check</h1>
  <p>A real browser on a GitHub Actions runner opened this page.</p>
  <dl>
    <dt>Run</dt><dd data-testid="run-id">${id}</dd>
    <dt>Time (UTC)</dt><dd data-testid="time">${when}</dd>
  </dl>
</main>
</body>
</html>`;
}

export interface SmokeServer {
  origin: string;
  close(): Promise<void>;
}

export async function startSmokeServer(runId: string, now: () => Date): Promise<SmokeServer> {
  const server: Server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderSmokePage(runId, now()));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  });

  // Port 0 asks the system for any free port. 127.0.0.1 keeps it private.
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;

  return {
    origin: `http://127.0.0.1:${String(port)}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
