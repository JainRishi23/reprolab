import { describe, expect, it, vi } from 'vitest';
import { withTransition, type StartTransition } from './transition';

/** Stands in for the browser. It makes the change, then ends the way it is told to. */
function browser(ready: Promise<unknown>, finished: Promise<unknown>): StartTransition {
  return (update) => {
    update();
    return { ready, finished };
  };
}

describe('withTransition', () => {
  it('makes the change at once in a browser without view transitions', async () => {
    const update = vi.fn();
    await withTransition(update, undefined);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('makes the change through the browser when it has view transitions', async () => {
    const update = vi.fn();
    await withTransition(update, browser(Promise.resolve(), Promise.resolve()));
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('does not fail when the fade is cut short', async () => {
    // What a browser does when the window is resized in the middle of a fade.
    const aborted = new Error('Transition was aborted because of invalid state');
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const update = vi.fn();
      await expect(
        withTransition(update, browser(Promise.reject(aborted), Promise.resolve())),
      ).resolves.toBeUndefined();
      expect(update).toHaveBeenCalledTimes(1);
      // Give Node a turn to report a failure nobody handled.
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('still ends when the browser reports that the whole transition failed', async () => {
    const failed = new Error('failed');
    await expect(
      withTransition(vi.fn(), browser(Promise.reject(failed), Promise.reject(failed))),
    ).resolves.toBeUndefined();
  });
});
