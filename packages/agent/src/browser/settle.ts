import type { Page } from 'playwright';

/**
 * Waits until the page has had no network request in flight for a moment.
 *
 * A person waits to see the result of a click before the next action. The
 * agent does the same, so its next look at the page shows the finished
 * result and not a half-updated one. The generated test contains the same
 * wait (see testgen/template.ts).
 */
export function trackRequests(page: Page): () => Promise<void> {
  let inFlight = 0;
  const done = (): void => {
    inFlight = Math.max(0, inFlight - 1);
  };
  page.on('request', () => {
    inFlight += 1;
  });
  page.on('requestfinished', done);
  page.on('requestfailed', done);

  return async () => {
    const deadline = Date.now() + 5000;
    let quietSince = Date.now();
    while (Date.now() < deadline) {
      if (inFlight > 0) quietSince = Date.now();
      else if (Date.now() - quietSince >= 150) return;
      await page.waitForTimeout(25);
    }
  };
}
