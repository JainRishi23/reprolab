import type { ReactNode } from 'react';
import { useTheme } from '../hooks/useTheme';
import { Link, usePath } from '../router';
import { ExternalIcon, LogoMark, MoonIcon, SunIcon } from './icons';

const NAV = [
  { to: '/', label: 'Home' },
  { to: '/history', label: 'History' },
  { to: '/benchmark', label: 'Benchmark' },
  { to: '/how-it-works', label: 'How it works' },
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
        className="sr-only rounded-control bg-brand px-4 py-3 font-semibold text-on-brand focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-10"
      >
        Skip to the content
      </a>

      <header className="border-b border-line bg-surface">
        {/* On a phone the menu drops to its own row and scrolls sideways if it has to. */}
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 px-4 sm:gap-x-8 sm:px-6">
          <Link
            to="/"
            className="mr-auto flex min-h-14 items-center gap-2.5 text-lg font-semibold tracking-tight text-ink"
          >
            <LogoMark />
            <span translate="no">ReproLab</span>
          </Link>

          <nav
            aria-label="Main"
            className="order-last -mx-1 flex w-full overflow-x-auto [scrollbar-width:none] sm:order-none sm:mx-0 sm:w-auto"
          >
            {NAV.map((item) => {
              const current = isCurrent(path, item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={current ? 'page' : undefined}
                  className={`flex min-h-11 shrink-0 items-center border-b-2 px-3 text-sm whitespace-nowrap transition-colors duration-150 sm:min-h-14 ${
                    current
                      ? 'border-brand font-semibold text-ink'
                      : 'border-transparent font-medium text-ink-2 hover:text-ink'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'}
            className="flex size-11 cursor-pointer items-center justify-center rounded-control text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink"
          >
            {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
          </button>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        {children}
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 px-4 text-sm text-ink-2 sm:px-6">
          <p className="py-3">A portfolio project. It runs on free hosting only.</p>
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
