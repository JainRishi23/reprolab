import type { ReactNode } from 'react';
import { useTheme } from '../hooks/useTheme';
import { Link, usePath } from '../router';

const NAV = [
  { to: '/', label: 'Home' },
  { to: '/history', label: 'Run history' },
  { to: '/benchmark', label: 'Benchmark' },
  { to: '/how-it-works', label: 'How it works' },
];

function isCurrent(path: string, to: string): boolean {
  return to === '/' ? path === '/' : path === to || path.startsWith(`${to}/`);
}

export function Layout({ children }: { children: ReactNode }) {
  const path = usePath();
  const [theme, toggleTheme] = useTheme();

  return (
    <div className="mx-auto flex min-h-screen max-w-4xl flex-col px-4 sm:px-6">
      {/* Lets keyboard users jump past the menu. Visible only when focused. */}
      <a
        href="#main"
        className="sr-only rounded bg-emerald-700 px-3 py-2 text-white focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        Skip to the content
      </a>

      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-zinc-200 py-4 dark:border-zinc-800">
        <Link
          to="/"
          className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400"
        >
          ReproLab
        </Link>
        <nav aria-label="Main" className="flex flex-wrap items-center gap-1 text-sm">
          {NAV.map((item) => {
            const current = isCurrent(path, item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={current ? 'page' : undefined}
                className={`rounded-md px-2.5 py-1.5 font-medium ${
                  current
                    ? 'bg-zinc-200 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-50'
                    : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-900'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={toggleTheme}
            aria-pressed={theme === 'dark'}
            className="ml-1 rounded-md border border-zinc-300 px-2.5 py-1.5 font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            Dark mode
          </button>
        </nav>
      </header>

      <main id="main" className="flex-1 py-8">
        {children}
      </main>

      <footer className="border-t border-zinc-200 py-5 text-sm text-zinc-500 dark:border-zinc-800">
        A portfolio project.{' '}
        <a
          href="https://github.com/JainRishi23/reprolab"
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2 hover:text-zinc-700 dark:hover:text-zinc-300"
        >
          Source on GitHub
        </a>
      </footer>
    </div>
  );
}
