import type { ReactNode } from 'react';
import { useTheme } from '../hooks/useTheme';
import { Link, usePath } from '../router';
import {
  BenchmarkIcon,
  ExternalIcon,
  FlowIcon,
  HistoryIcon,
  HomeIcon,
  IconSwap,
  LogoMark,
  MoonIcon,
  SunIcon,
} from './icons';

const NAV = [
  { to: '/', label: 'Home', Icon: HomeIcon },
  { to: '/history', label: 'History', Icon: HistoryIcon },
  { to: '/benchmark', label: 'Benchmark', Icon: BenchmarkIcon },
  { to: '/how-it-works', label: 'How it works', Icon: FlowIcon },
];

function isCurrent(path: string, to: string): boolean {
  if (to === '/') return path === '/';
  // A single run belongs to the history.
  if (to === '/history' && path.startsWith('/runs/')) return true;
  return path === to || path.startsWith(`${to}/`);
}

/** The frame around every page: top bar, the page itself, and the footer. */
export function Layout({ children }: { children: ReactNode }) {
  const path = usePath();
  const [theme, toggleTheme] = useTheme();

  return (
    <div className="flex min-h-dvh flex-col">
      {/* Lets keyboard users jump past the menu. Visible only when focused. */}
      <a
        href="#main"
        className="sr-only rounded-control bg-brand px-4 py-3 font-semibold text-on-brand focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-30"
      >
        Skip to the content
      </a>

      <header className="site-header sticky top-0 z-20 bg-bg">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center gap-4 px-4 sm:px-8">
          <Link
            to="/"
            className="display mr-auto flex min-h-11 items-center gap-3 text-lg text-ink"
          >
            <LogoMark />
            <span translate="no">ReproLab</span>
          </Link>

          {/*
           * One menu, two places. On a wide screen it sits in the top bar. On a
           * phone it is a bar at the bottom, where a thumb can reach it.
           */}
          <nav
            aria-label="Main"
            className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-line bg-surface px-1 pb-[env(safe-area-inset-bottom)] md:static md:flex md:gap-1 md:border-0 md:bg-transparent md:p-0"
          >
            {NAV.map(({ to, label, Icon }) => {
              const current = isCurrent(path, to);
              return (
                <Link
                  key={to}
                  to={to}
                  aria-current={current ? 'page' : undefined}
                  className={`press flex min-h-15 flex-col items-center justify-center gap-1 rounded-control text-xs whitespace-nowrap md:min-h-11 md:px-4 md:text-sm ${
                    current
                      ? 'font-semibold text-brand md:bg-sunken md:text-ink'
                      : 'font-medium text-ink-2 hover:text-ink'
                  }`}
                >
                  <Icon className="size-5 md:hidden" />
                  {label}
                </Link>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'}
            className="press flex size-11 cursor-pointer items-center justify-center rounded-control text-ink-2 hover:bg-sunken hover:text-ink"
          >
            <IconSwap
              shown={theme === 'dark' ? 1 : 0}
              icons={[<MoonIcon key="moon" />, <SunIcon key="sun" />]}
            />
          </button>
        </div>
      </header>

      {/* One screen tall at least, so the footer does not jump while a page loads. */}
      <main id="main" className="mx-auto min-h-dvh w-full max-w-7xl flex-1 px-4 pt-8 pb-16 sm:px-8 sm:pt-14 sm:pb-24">
        {children}
      </main>

      {/* The space at the bottom keeps the footer clear of the phone menu. */}
      <footer className="mx-auto w-full max-w-7xl px-4 pb-[calc(4.5rem+env(safe-area-inset-bottom))] sm:px-8 md:pb-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 border-t border-line pt-3 text-sm text-ink-2">
          <p className="py-2">A portfolio project. It runs on free hosting only.</p>
          <a
            href="https://github.com/JainRishi23/reprolab"
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 font-medium text-ink underline decoration-1 underline-offset-[3px] hover:decoration-2"
          >
            Source on GitHub
            <ExternalIcon className="size-4" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </div>
      </footer>
    </div>
  );
}
