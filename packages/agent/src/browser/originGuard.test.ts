import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { chromium, type Page } from 'playwright';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { guardedLaunchOptions, installOriginGuard, isAllowed } from './originGuard.js';

describe('isAllowed', () => {
  const shop = 'http://127.0.0.1:4173';

  it.each([
    'http://127.0.0.1:4173/',
    'http://127.0.0.1:4173/cart?x=1',
    'data:image/png;base64,AAAA',
    'about:blank',
  ])('allows %s', (url) => {
    expect(isAllowed(url, shop)).toBe(true);
  });

  it.each([
    'https://evil.example/',
    'http://127.0.0.1:9999/', // same machine, different port: a different site
    'http://localhost:4173/', // a different host name is a different origin
    'https://127.0.0.1:4173/', // a different scheme
    'http://127.0.0.1:4173.evil.example/', // looks similar, is not
    'http://169.254.169.254/latest/meta-data/', // cloud metadata address
    'file:///etc/passwd',
    'not a url',
  ])('blocks %s', (url) => {
    expect(isAllowed(url, shop)).toBe(false);
  });
});

describe('guardedLaunchOptions', () => {
  it('sends everything to a dead proxy except the allowed host and port', () => {
    expect(guardedLaunchOptions('http://127.0.0.1:4173')).toEqual({
      proxy: { server: 'http://127.0.0.1:9', bypass: '<-loopback>,127.0.0.1:4173' },
    });
  });

  it('refuses an origin without a port, which would allow a whole host', () => {
    expect(() => guardedLaunchOptions('http://localhost')).toThrow('port');
  });
});

// Two tiny sites on this machine: the allowed one and a "foreign" one.
// The allowed page tries hard to reach the foreign site.
describe('origin guard (real browser)', () => {
  let allowed: Server;
  let foreign: Server;
  let allowedOrigin: string;
  let foreignOrigin: string;
  let foreignHits: string[] = [];

  const listen = async (server: Server): Promise<string> => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  };

  beforeAll(async () => {
    foreign = createServer((req, res) => {
      foreignHits.push(req.url ?? '');
      res.writeHead(200, { 'Content-Type': 'text/html', 'Access-Control-Allow-Origin': '*' });
      res.end('<h1 id="foreign">foreign site</h1>');
    });
    foreignOrigin = await listen(foreign);

    allowed = createServer((req, res) => {
      if (req.url === '/redirect') {
        res.writeHead(302, { Location: `${foreignOrigin}/via-redirect` });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<h1 id="home">allowed site</h1>
        <img src="${foreignOrigin}/pixel.png" alt="">
        <a id="out" href="${foreignOrigin}/via-link">leave</a>
        <script>
          fetch('${foreignOrigin}/via-fetch')
            .then(() => { document.title = 'fetch worked'; })
            .catch(() => { document.title = 'fetch blocked'; });
        </script>`);
    });
    allowedOrigin = await listen(allowed);
  });

  beforeEach(() => {
    foreignHits = [];
  });

  afterAll(() => {
    allowed.close();
    foreign.close();
  });

  /** Everything a page could try in order to reach the foreign site. */
  async function tryToEscape(page: Page): Promise<void> {
    // The allowed page itself loads. Its image and its fetch point outside.
    await page.goto(`${allowedOrigin}/`);
    await expect.poll(() => page.locator('#home').innerText()).toBe('allowed site');
    await expect.poll(() => page.title()).toBe('fetch blocked');

    // Clicking a link to the other site does not get there.
    await page.click('#out').catch(() => undefined);
    await page.waitForTimeout(300);
    expect(await page.locator('#foreign').count()).toBe(0);

    // A direct visit is blocked.
    await expect(page.goto(`${foreignOrigin}/direct`)).rejects.toThrow();

    // An allowed URL that redirects to the other site is blocked.
    await expect(page.goto(`${allowedOrigin}/redirect`)).rejects.toThrow();
    expect(await page.locator('#foreign').count()).toBe(0);
  }

  it('with both layers: the foreign site never receives a single request', async () => {
    const browser = await chromium.launch(guardedLaunchOptions(allowedOrigin));
    try {
      const context = await browser.newContext();
      const guard = await installOriginGuard(context, allowedOrigin);
      await tryToEscape(await context.newPage());

      expect(foreignHits).toEqual([]);
      // The interception layer saw and recorded the attempts it can see.
      expect(guard.blocked.length).toBeGreaterThanOrEqual(3);
      expect(guard.blocked.every((url) => url.startsWith(foreignOrigin))).toBe(true);
    } finally {
      await browser.close();
    }
  });

  it('the network wall alone is enough, even with no request interception', async () => {
    const browser = await chromium.launch(guardedLaunchOptions(allowedOrigin));
    try {
      await tryToEscape(await browser.newPage());
      expect(foreignHits).toEqual([]);
    } finally {
      await browser.close();
    }
  });

  it('documents why the second layer exists: interception alone misses redirects', async () => {
    const browser = await chromium.launch();
    try {
      const context = await browser.newContext();
      await installOriginGuard(context, allowedOrigin);
      const page = await context.newPage();
      await page.goto(`${allowedOrigin}/redirect`).catch(() => undefined);
      // If this ever becomes [], Playwright changed and the note in
      // originGuard.ts can be updated. Until then it proves the gap is real.
      expect(foreignHits).toEqual(['/via-redirect']);
    } finally {
      await browser.close();
    }
  });
});
