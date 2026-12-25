import type { Page } from 'playwright';
import type { ConsoleEntry, NetworkEntry } from '@reprolab/shared';

/**
 * Evidence from the agent's browser session, shown next to the result:
 * console warnings and errors, and the calls the page made to the shop's API.
 */
export interface Evidence {
  /** The recorded video file, when recording was on. */
  videoPath: string | null;
  console: ConsoleEntry[];
  network: NetworkEntry[];
}

const MAX_CONSOLE_ENTRIES = 100;
const MAX_NETWORK_ENTRIES = 200;

export function collectEvidence(page: Page): Pick<Evidence, 'console' | 'network'> {
  const consoleEntries: ConsoleEntry[] = [];
  const network: NetworkEntry[] = [];

  page.on('console', (message) => {
    const type = message.type();
    if ((type === 'error' || type === 'warning') && consoleEntries.length < MAX_CONSOLE_ENTRIES) {
      consoleEntries.push({ level: type, text: message.text().slice(0, 500) });
    }
  });
  page.on('pageerror', (error) => {
    if (consoleEntries.length < MAX_CONSOLE_ENTRIES) {
      consoleEntries.push({ level: 'error', text: error.message.slice(0, 500) });
    }
  });

  // Only API calls are interesting. Scripts and styles are left out.
  const note = (url: string, method: string, status: number | null): void => {
    const { pathname, search } = new URL(url);
    if (pathname.startsWith('/api/') && network.length < MAX_NETWORK_ENTRIES) {
      network.push({ method, path: (pathname + search).slice(0, 200), status });
    }
  };
  page.on('requestfinished', (request) => {
    void request
      .response()
      .then((response) => {
        note(request.url(), request.method(), response?.status() ?? null);
      })
      .catch(() => undefined);
  });
  page.on('requestfailed', (request) => {
    note(request.url(), request.method(), null);
  });

  return { console: consoleEntries, network };
}
