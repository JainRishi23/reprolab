import type { Page } from 'playwright';
import { MAX_SCREENSHOT_BYTES } from '@reprolab/shared';

/**
 * Takes a JPEG screenshot that fits under the size limit.
 *
 * Screenshots are stored in a free 512 MB database, so each one is capped.
 * If the first try is too big, the quality is lowered and it is taken again.
 */
const QUALITY_STEPS = [60, 40, 25, 12] as const;

export async function takeScreenshot(
  page: Page,
  maxBytes: number = MAX_SCREENSHOT_BYTES,
): Promise<Buffer> {
  let smallest: Buffer | null = null;
  for (const quality of QUALITY_STEPS) {
    // scale: 'css' gives one image pixel per CSS pixel, whatever the screen.
    const image = await page.screenshot({ type: 'jpeg', quality, scale: 'css' });
    if (image.byteLength <= maxBytes) return image;
    smallest = image;
  }
  throw new Error(
    `Screenshot is ${String(smallest?.byteLength ?? 0)} bytes even at the lowest quality (limit ${String(maxBytes)})`,
  );
}
