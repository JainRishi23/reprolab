import type { Page } from 'playwright';

/**
 * What the agent "sees": the page's accessibility tree, as text.
 *
 * It is the same tree a screen reader uses: roles, names and text, with no
 * styling and no HTML. Each element carries a short id such as [ref=e12].
 * The model points at an element by that id. The ids are only valid for the
 * newest snapshot.
 */

/** About 1,500 tokens. A bigger page is cut, because every token costs. */
export const MAX_SNAPSHOT_CHARS = 6000;

export interface RefInfo {
  role: string;
  /** The accessible name, or null when the element has none. */
  name: string | null;
  disabled: boolean;
}

export interface PageSnapshot {
  text: string;
  /** Path and query, e.g. "/cart" or "/?q=mug". Never the full address. */
  path: string;
  title: string;
  refs: Map<string, RefInfo>;
  truncated: boolean;
}

// One line of the tree: `- button "Add Blue Mug to cart" [disabled] [ref=e24]: Add to cart`
// A line with special characters is wrapped in quotes by the YAML writer.
const LINE = /^\s*- ['"]?([a-z]+)(?: "((?:[^"\\]|\\.)*)")?((?: \[[^\]]*\])*)/;

export function parseRefs(text: string): Map<string, RefInfo> {
  const refs = new Map<string, RefInfo>();
  for (const line of text.split('\n')) {
    const match = LINE.exec(line);
    if (!match) continue;
    const [, role, rawName, attributes = ''] = match;
    const ref = /\[ref=([a-z]*\d+)\]/.exec(attributes)?.[1];
    if (role === undefined || ref === undefined) continue;
    let name: string | null = null;
    if (rawName !== undefined) {
      try {
        name = JSON.parse(`"${rawName}"`) as string;
      } catch {
        name = rawName;
      }
    }
    refs.set(ref, { role, name, disabled: attributes.includes('[disabled]') });
  }
  return refs;
}

export function truncateSnapshot(text: string, maxChars = MAX_SNAPSHOT_CHARS): string {
  if (text.length <= maxChars) return text;
  // Cut at a line end, so no element is left half written.
  const cut = text.lastIndexOf('\n', maxChars);
  return `${text.slice(0, cut > 0 ? cut : maxChars)}\n# (the rest of the page was cut to save space)`;
}

export async function takeSnapshot(page: Page): Promise<PageSnapshot> {
  const full = await page.ariaSnapshot({ mode: 'ai' });
  const text = truncateSnapshot(full);
  const url = new URL(page.url());
  return {
    text,
    path: url.pathname + url.search,
    title: await page.title(),
    // Only ids the model was actually shown can be used.
    refs: parseRefs(text),
    truncated: text.length !== full.length,
  };
}
