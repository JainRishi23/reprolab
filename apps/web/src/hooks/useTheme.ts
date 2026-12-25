import { useCallback, useState } from 'react';

export type Theme = 'light' | 'dark';

const KEY = 'reprolab-theme';

/** The colour of the top bar in each theme. Same values as --surface in index.css. */
const BAR_COLOUR: Record<Theme, string> = { light: '#ffffff', dark: '#161f33' };

function current(): Theme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

/** The theme is a class on <html>. The choice is remembered in localStorage. */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(current);

  const toggle = useCallback(() => {
    const next: Theme = current() === 'dark' ? 'light' : 'dark';
    document.documentElement.classList.toggle('dark', next === 'dark');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLOUR[next]);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Storage can be blocked. The switch still works for this visit.
    }
    setTheme(next);
  }, []);

  return [theme, toggle];
}
