/** The part of the browser's view transition that this file uses. */
export interface Transition {
  ready: Promise<unknown>;
  finished: Promise<unknown>;
}

export type StartTransition = (update: () => void) => Transition;

/** The browser's own cross-fade, or nothing in a browser that has none. */
export function browserTransition(): StartTransition | undefined {
  if (!('startViewTransition' in document)) return undefined;
  return (update) => document.startViewTransition(update);
}

/**
 * Makes a change to the page behind a cross-fade, or at once when the browser
 * has no cross-fade. The promise ends when the fade is over. It never fails.
 *
 * A fade can be cut short: the window is resized, a phone is turned, or the
 * next change starts before this one ends. The browser then reports a failure,
 * but the change itself has already been made. Only the fade was skipped, so
 * there is nothing to report and nothing to undo.
 */
export function withTransition(
  update: () => void,
  start: StartTransition | undefined,
): Promise<void> {
  if (!start) {
    update();
    return Promise.resolve();
  }
  const transition = start(update);
  const ignore = (): void => undefined;
  transition.ready.catch(ignore);
  return transition.finished.then(ignore, ignore);
}
