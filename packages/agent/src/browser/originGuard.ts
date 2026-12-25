import type { BrowserContext, LaunchOptions } from 'playwright';

/**
 * Locks a browser to one site. This is the hard wall behind the rule
 * "only the demo shop's localhost address may be opened".
 *
 * The action schema already refuses full URLs. But a page can still contain a
 * link, a script or a redirect that points elsewhere, and rules written in a
 * prompt can be talked around. A blocked network request cannot.
 *
 * There are two layers, because a test showed that one is not enough:
 *
 * 1. Request interception (installOriginGuard). Every request the page starts
 *    is checked and aborted if it is for another site. It also records what
 *    was blocked. Its gap: when an allowed URL answers with a redirect, the
 *    browser follows the redirect by itself and the check is not run again.
 *
 * 2. A dead proxy (guardedLaunchOptions). The browser is told to send all
 *    traffic through a proxy that does not exist, except traffic to the one
 *    allowed host and port. This sits in the browser's network stack, so it
 *    also covers redirects, WebSockets and anything else.
 */

/** Nothing listens on port 9 here, so every proxied request fails at once. */
const DEAD_PROXY = 'http://127.0.0.1:9';

/**
 * Launch options that make the allowed origin the only reachable site.
 * The browser must be launched after the site's port is known.
 */
export function guardedLaunchOptions(allowedOrigin: string): LaunchOptions {
  const url = new URL(allowedOrigin);
  if (url.port === '') {
    throw new Error('The allowed origin must include a port');
  }
  return {
    proxy: {
      server: DEAD_PROXY,
      // Two rules, and their order matters because a later rule wins:
      // 1. "<-loopback>" removes Chromium's habit of letting all localhost
      //    traffic skip the proxy. Without it, every other port on this
      //    machine would be reachable.
      // 2. "host:port" then lets exactly the allowed site go direct.
      bypass: `<-loopback>,${url.hostname}:${url.port}`,
    },
  };
}

export interface OriginGuard {
  /** URLs that were blocked by request interception, for the run's logs. */
  readonly blocked: readonly string[];
}

export async function installOriginGuard(
  context: BrowserContext,
  allowedOrigin: string,
): Promise<OriginGuard> {
  const allowed = new URL(allowedOrigin).origin;
  const blocked: string[] = [];

  await context.route('**/*', async (route) => {
    const url = route.request().url();
    if (isAllowed(url, allowed)) {
      await route.continue();
      return;
    }
    if (blocked.length < 100) blocked.push(url.slice(0, 200));
    await route.abort('blockedbyclient');
  });

  return { blocked };
}

export function isAllowed(requestUrl: string, allowedOrigin: string): boolean {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return false;
  }
  // data: and blob: never leave the machine. about:blank is the empty tab.
  if (url.protocol === 'data:' || url.protocol === 'blob:' || url.protocol === 'about:') {
    return true;
  }
  return url.origin === allowedOrigin;
}
