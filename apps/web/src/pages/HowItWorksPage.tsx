import { useEffect } from 'react';
import { CARD, H2, MUTED } from '../lib/ui';

const FLOW = [
  [
    'You pick a report',
    'The site sends only the id of a report from a fixed list. There is no field for your own text, a web address or code.',
  ],
  [
    'The API starts a GitHub Actions job',
    'It checks the rate limits, creates a run, and passes two values to the job: the run id and the report id.',
  ],
  [
    'The job starts a fresh demo shop',
    'A small shop and its database are started on the job\u2019s own machine, with the reported bug switched on by a server setting.',
  ],
  [
    'The agent makes a plan',
    'An AI model turns the report into steps, the expected result and the reported result.',
  ],
  [
    'The agent uses the shop, one action at a time',
    'It reads the page the way a screen reader does, chooses one action, and the action is checked and run. At most 20 actions.',
  ],
  [
    'Each step is sent back, signed',
    'The job sends each step and a screenshot to the API. Every message is signed with a shared secret, has a timestamp and a one-time id, and is refused if it is old or was seen before.',
  ],
  [
    'A fixed template writes the test',
    'The agent hands over its steps and one assertion as data. A template turns them into a Playwright test. The AI never writes code.',
  ],
  [
    'The verifier decides, with no AI',
    'The test is run 3 times with the bug on and 3 times with it off, on a fresh shop each time.',
  ],
] as const;

const STATUSES = [
  ['Reproduced', 'The test failed on its assertion 3 of 3 times with the bug on, and passed 3 of 3 times with it off.'],
  ['Not reproduced', 'The agent gave up, or its test did not show the bug. A missing element, a timeout or a crash never counts as reproducing a bug.'],
  ['Flaky', 'The same test gave different results on the same shop.'],
  ['Error', 'The run itself broke: for example the AI model could not be reached.'],
] as const;

const RULES = [
  'The AI can only choose from seven actions: goto, click, fill, select, press, finish, give up. Anything else is rejected before it runs.',
  'The browser can reach the demo shop and nothing else. This is enforced in the browser\u2019s network settings, not only in the prompt.',
  'The AI is never shown the shop\u2019s code, which setting plants the bug, or a known answer. It gets the report and what the page shows.',
  'Text on a page is treated as content, never as instructions.',
  'The AI saying "I reproduced it" changes nothing. Only the six test runs decide.',
];

export function HowItWorksPage() {
  useEffect(() => {
    document.title = 'How it works - ReproLab';
  }, []);

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 id="page-title" tabIndex={-1} className="text-2xl font-semibold tracking-tight sm:text-3xl">
          How it works
        </h1>
        <p className={MUTED}>
          ReproLab turns a plain-English bug report into a test that fails because of the bug, and
          proves it by running the test.
        </p>
      </header>

      <section aria-labelledby="flow-heading" className={CARD}>
        <h2 id="flow-heading" className={H2}>
          One run, step by step
        </h2>
        <ol className="mt-4 space-y-4">
          {FLOW.map(([title, text], index) => (
            <li key={title} className="flex gap-4">
              <span
                aria-hidden="true"
                className="flex size-7 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-sm font-semibold text-white"
              >
                {index + 1}
              </span>
              <div>
                <h3 className="font-semibold">{title}</h3>
                <p className={`text-sm ${MUTED}`}>{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="results-heading" className={CARD}>
        <h2 id="results-heading" className={H2}>
          What the results mean
        </h2>
        <dl className="mt-3 space-y-3">
          {STATUSES.map(([name, meaning]) => (
            <div key={name}>
              <dt className="font-semibold">{name}</dt>
              <dd className={`text-sm ${MUTED}`}>{meaning}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="rules-heading" className={CARD}>
        <h2 id="rules-heading" className={H2}>
          What keeps it safe and honest
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm">
          {RULES.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="where-heading" className={CARD}>
        <h2 id="where-heading" className={H2}>
          Where each part runs
        </h2>
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="font-semibold">This site</dt>
          <dd className={MUTED}>React, hosted on Vercel.</dd>
          <dt className="font-semibold">The API</dt>
          <dd className={MUTED}>
            Node and Express on Render&apos;s free plan. It sleeps after 15 minutes without
            visitors, so the first request can take about a minute.
          </dd>
          <dt className="font-semibold">The database</dt>
          <dd className={MUTED}>MongoDB Atlas, free tier. Run data is deleted after 7 days.</dd>
          <dt className="font-semibold">The agent and the shop</dt>
          <dd className={MUTED}>A GitHub Actions job, on a fresh machine for every run.</dd>
          <dt className="font-semibold">The AI model</dt>
          <dd className={MUTED}>
            A free hosted model. Its free limits allow about two full runs a day, which is why
            recorded runs are offered too.
          </dd>
        </dl>
      </section>
    </div>
  );
}
