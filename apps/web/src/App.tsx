import { useEffect, useRef } from 'react';
import { RUN_ID_PATTERN } from '@reprolab/shared';
import { Layout } from './components/Layout';
import { LINK, PageHeader } from './components/ui';
import { BenchmarkPage } from './pages/BenchmarkPage';
import { HistoryPage } from './pages/HistoryPage';
import { HomePage } from './pages/HomePage';
import { HowItWorksPage } from './pages/HowItWorksPage';
import { RecordedListPage, RecordedRunPage } from './pages/RecordedPage';
import { RunPage } from './pages/RunPage';
import { Link, usePath } from './router';

function pageFor(path: string) {
  if (path === '/') return <HomePage />;
  if (path === '/history') return <HistoryPage />;
  if (path === '/benchmark') return <BenchmarkPage />;
  if (path === '/how-it-works') return <HowItWorksPage />;
  if (path === '/recorded') return <RecordedListPage />;

  const recorded = /^\/recorded\/([a-z0-9-]{1,60})$/.exec(path)?.[1];
  if (recorded !== undefined) return <RecordedRunPage name={recorded} />;

  const runId = /^\/runs\/([a-f0-9]{24})$/.exec(path)?.[1];
  if (runId !== undefined && RUN_ID_PATTERN.test(runId)) return <RunPage runId={runId} />;

  return (
    <div className="space-y-4">
      <PageHeader title="Page not found">There is nothing at this address.</PageHeader>
      <p>
        <Link to="/" className={`inline-flex min-h-11 items-center ${LINK}`}>
          Back to the home page
        </Link>
      </p>
    </div>
  );
}

export function App() {
  const path = usePath();

  // After moving to another page, put keyboard focus on its heading, so
  // screen-reader users hear where they are.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    document.getElementById('page-title')?.focus({ preventScroll: true });
  }, [path]);

  return <Layout>{pageFor(path)}</Layout>;
}
