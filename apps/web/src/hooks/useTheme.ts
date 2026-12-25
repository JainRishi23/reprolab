import { useCallback, useState } from 'react';
import { flushSync } from 'react-dom';
import { browserTransition, withTransition } from '../lib/transition';

export type Theme = 'light' | 'dark';

const KEY = 'reprolab-theme';

/** The colour of the top bar in each theme. Same values as --bg in index.css. */
const BAR_COLOUR: Record<Theme, string> = { light: '#f8f5f7', dark: '#160e14' };

function current(): Theme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

/** The theme is a class on <html>. The choice is remembered in localStorage. */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(current);

  const toggle = useCallback(() => {
    const root = document.documentElement;
    const next: Theme = current() === 'dark' ? 'light' : 'dark';
    const change = (): void => {
      root.classList.toggle('dark', next === 'dark');
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLOUR[next]);
      flushSync(() => {
        setTheme(next);
      });
    };
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Storage can be blocked. The switch still works for this visit.
    }
    const start = browserTransition();
    if (!start) {
      change();
      return;
    }
    // Every colour changes at once behind one cross-fade.
    root.classList.add('theme-switching');
    void withTransition(change, start).then(() => {
      root.classList.remove('theme-switching');
    });
  }, []);

  return [theme, toggle];
}
