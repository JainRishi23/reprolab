import { useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { browserTransition, withTransition } from './lib/transition';

/**
 * A very small router. The site has a handful of pages, so a library is not
 * needed. Links change the address without loading a new page. The host
 * (Vercel) answers every address with the same HTML.
 */
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
}

export function navigate(to: string): void {
  const move = (): void => {
    window.history.pushState(null, '', to);
    // Draw the new page now, so the browser can fade from the old one to it.
    flushSync(() => {
      for (const listener of listeners) listener();
    });
    // "instant": a new page starts at its top. It does not scroll up to it.
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  // Older browsers have no view transitions. They change page at once.
  void withTransition(move, browserTransition());
}

export function usePath(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname);
}

export function Link(props: {
  to: string;
  className?: string;
  children: ReactNode;
  'aria-current'?: 'page' | undefined;
}) {
  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    // Let the browser handle "open in new tab" and similar.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    navigate(props.to);
  };
  return (
    <a
      href={props.to}
      onClick={onClick}
      className={props.className}
      aria-current={props['aria-current']}
    >
      {props.children}
    </a>
  );
}
