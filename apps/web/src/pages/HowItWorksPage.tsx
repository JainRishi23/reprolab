import { useEffect } from 'react';
import { ProofGrid } from '../components/ProofGrid';
import { Badge, MEASURE, MUTED, PageHeader, Panel, type Tone } from '../components/ui';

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

const STATUSES: readonly [string, Tone, string][] = [
  [
    'Reproduced',
    'good',
    'The test failed on its assertion 3 of 3 times with the bug on, and passed 3 of 3 times with it off.',
  ],
  [
    'Not reproduced',
    'neutral',
    'The agent gave up, or its test did not show the bug. A missing element, a timeout or a crash never counts as reproducing a bug.',
  ],
  ['Flaky', 'warn', 'The same test gave different results on the same shop.'],
  ['Error', 'bad', 'The run itself broke: for example the AI model could not be reached.'],
];

const RULES = [
  'The AI can only choose from seven actions: goto, click, fill, select, press, finish, give up. Anything else is rejected before it runs.',
  'The browser can reach the demo shop and nothing else. This is enforced in the browser\u2019s network settings, not only in the prompt.',
  'The AI is never shown the shop\u2019s code, which setting plants the bug, or a known answer. It gets the report and what the page shows.',
  'Text on a page is treated as content, never as instructions.',
  'The AI saying \u201CI reproduced it\u201D changes nothing. Only the six test runs decide.',
];

const PLACES = [
  ['This site', 'React, hosted on Vercel.'],
  [
    'The API',
    'Node and Express on Render\u2019s free plan. It sleeps after 15 minutes without visitors, so the first request can take about a minute.',
  ],
  ['The database', 'MongoDB Atlas, free tier. Run data is deleted after 7 days.'],
  ['The agent and the shop', 'A GitHub Actions job, on a fresh machine for every run.'],
  [
    'The AI model',
    'A free hosted model. Its free limits allow about two full runs a day, which is why recorded runs are offered too.',
  ],
] as const;

export function HowItWorksPage() {
  useEffect(() => {
    document.title = 'How it works - ReproLab';
  }, []);

  return (
    <div className="space-y-10 sm:space-y-12">
      <PageHeader title="How it works">
        ReproLab turns a plain-English bug report into a test that fails because of the bug, and
        proves it by running the test.
      </PageHeader>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-14">
        <section aria-labelledby="flow-heading">
          <h2 id="flow-heading" className="text-2xl font-semibold tracking-tight">
            One run, step by step
          </h2>
          {/* These happen in order, so they are numbered and joined by a line. */}
          <ol className="mt-6">
            {FLOW.map(([title, text], index) => (
              <li key={title} className="relative flex gap-4 pb-7 last:pb-0">
                {index < FLOW.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="absolute top-9 bottom-1 left-[0.9375rem] w-px bg-line-strong"
                  />
                )}
                <span
                  aria-hidden="true"
                  className="flex size-8 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface text-sm font-semibold tabular-nums"
                >
                  {index + 1}
                </span>
                <div className="space-y-1 pt-0.5">
                  <h3 className="text-lg font-semibold">{title}</h3>
                  <p className={`${MUTED} max-w-[58ch]`}>{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <div className="space-y-10">
          <Panel labelledBy="proof-heading">
            <h2 id="proof-heading" className="text-lg font-semibold">
              What &ldquo;reproduced&rdquo; looks like
            </h2>
            <div className="mt-4">
              <ProofGrid
                size="md"
                bugOn={['assertion_fail', 'assertion_fail', 'assertion_fail']}
                bugOff={['pass', 'pass', 'pass']}
              />
            </div>
            <p className={`mt-4 text-sm ${MUTED}`}>
              Six runs of the same test. With the bug switched on it must fail on its assertion
              every time. With the bug off it must pass every time. Any other pattern is not a
              reproduction.
            </p>
          </Panel>

          <section aria-labelledby="results-heading">
            <h2 id="results-heading" className="text-2xl font-semibold tracking-tight">
              What the results mean
            </h2>
            <dl className="mt-4 divide-y divide-line border-y border-line">
              {STATUSES.map(([name, tone, meaning]) => (
                <div key={name} className="space-y-2 py-4">
                  <dt>
                    <Badge tone={tone}>{name}</Badge>
                  </dt>
                  <dd className={`text-sm ${MUTED}`}>{meaning}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>

      <section aria-labelledby="rules-heading" className="border-t border-line pt-10">
        <h2 id="rules-heading" className="text-2xl font-semibold tracking-tight">
          What keeps it safe and honest
        </h2>
        <ul className={`mt-4 list-disc space-y-3 pl-5 marker:text-ink-2 ${MEASURE}`}>
          {RULES.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="where-heading" className="border-t border-line pt-10">
        <h2 id="where-heading" className="text-2xl font-semibold tracking-tight">
          Where each part runs
        </h2>
        <dl className="mt-4 divide-y divide-line border-y border-line">
          {PLACES.map(([name, text]) => (
            <div key={name} className="grid gap-x-8 gap-y-1 py-4 sm:grid-cols-[14rem_minmax(0,1fr)]">
              <dt className="font-semibold">{name}</dt>
              <dd className={`${MUTED} ${MEASURE}`}>{text}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
