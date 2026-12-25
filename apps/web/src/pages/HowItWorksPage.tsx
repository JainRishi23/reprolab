import { useEffect } from 'react';
import type { TestOutcome } from '@reprolab/shared';
import { ProofGrid } from '../components/ProofGrid';
import { Badge, MEASURE, MUTED, PageHeader, type Tone } from '../components/ui';

/** The steps of a run, in order, grouped by the place where they happen. */
const FLOW: readonly { place: string; first: number; steps: readonly [string, string][] }[] = [
  {
    place: 'On this site',
    first: 1,
    steps: [
      [
        'You pick a report',
        'The site sends only the id of a report from a fixed list. There is no field for your own text, a web address or code.',
      ],
    ],
  },
  {
    place: 'On the API',
    first: 2,
    steps: [
      [
        'The API starts a GitHub Actions job',
        'It checks the rate limits, creates a run, and passes two values to the job: the run id and the report id.',
      ],
    ],
  },
  {
    place: 'On a fresh GitHub machine',
    first: 3,
    steps: [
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
    ],
  },
];

const FAIL = 'assertion_fail';

/** Each result with one pattern of test runs that leads to it. */
const STATUSES: readonly {
  name: string;
  tone: Tone;
  meaning: string;
  bugOn: readonly TestOutcome[];
  bugOff: readonly TestOutcome[];
}[] = [
  {
    name: 'Reproduced',
    tone: 'good',
    meaning:
      'The test failed on its assertion every time with the bug on, and passed every time with it off. This is the only pattern that counts.',
    bugOn: [FAIL, FAIL, FAIL],
    bugOff: ['pass', 'pass', 'pass'],
  },
  {
    name: 'Not reproduced',
    tone: 'neutral',
    meaning:
      'The agent gave up, or its test did not show the bug. A missing element or a timeout never counts as reproducing a bug.',
    bugOn: ['pass', 'pass', 'pass'],
    bugOff: ['pass', 'pass', 'pass'],
  },
  {
    name: 'Flaky',
    tone: 'warn',
    meaning: 'The same test gave different results on the same shop.',
    bugOn: [FAIL, 'pass', FAIL],
    bugOff: ['pass', 'pass', 'pass'],
  },
  {
    name: 'Error',
    tone: 'bad',
    meaning:
      'The run itself broke: for example the test runner crashed, or the AI model could not be reached.',
    bugOn: [FAIL, 'crash', FAIL],
    bugOff: ['pass', 'pass', 'pass'],
  },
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
    <div className="space-y-20 sm:space-y-32">
      <PageHeader title="How it works">
        ReproLab turns a plain-English bug report into a test that fails because of the bug, and
        proves it by running the test.
      </PageHeader>

      <section aria-labelledby="flow-heading" className="space-y-8 sm:space-y-12">
        <h2 id="flow-heading" className="display text-2xl sm:text-3xl">
          One run, step by step
        </h2>
        <div className="space-y-12 sm:space-y-16">
          {FLOW.map(({ place, first, steps }) => (
            <div
              key={place}
              className="grid items-start gap-x-16 gap-y-6 border-t border-line pt-6 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]"
            >
              <h3 className="text-xl font-semibold tracking-tight text-brand lg:sticky lg:top-28">
                {place}
              </h3>
              {/* These happen in order, so they are numbered. */}
              <ol start={first} className="grid gap-x-12 gap-y-8 sm:grid-cols-2">
                {steps.map(([title, text], index) => (
                  <li
                    key={title}
                    className={`flex max-w-[60ch] gap-4 ${steps.length === 1 ? 'sm:col-span-2' : ''}`}
                  >
                    <span
                      aria-hidden="true"
                      className="display w-7 shrink-0 text-xl tabular-nums"
                    >
                      {first + index}
                    </span>
                    <div className="min-w-0 space-y-1.5">
                      <h4 className="text-lg font-semibold">{title}</h4>
                      <p className={MUTED}>{text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="results-heading"
        className="space-y-8 rounded-field bg-field p-3 text-on-field sm:space-y-10 sm:p-10"
      >
        <div className="space-y-4 px-3 pt-5 sm:p-0">
          <h2 id="results-heading" className="display text-2xl sm:text-3xl">
            Six test runs decide the result
          </h2>
          <p className={`text-on-field-2 ${MEASURE}`}>
            The same test runs 3 times with the bug switched on and 3 times with it off. The
            pattern decides the verdict. The AI does not get a vote.
          </p>
        </div>
        <dl className="grid gap-3 sm:grid-cols-2 sm:gap-4">
          {STATUSES.map(({ name, tone, meaning, bugOn, bugOff }) => (
            <div
              key={name}
              className="flex flex-col gap-5 rounded-panel bg-surface p-5 text-ink sm:p-7 xl:flex-row xl:items-start xl:gap-8"
            >
              <dt className="flex shrink-0 flex-col items-start gap-5">
                <Badge tone={tone}>{name}</Badge>
                <ProofGrid size="md" bugOn={bugOn} bugOff={bugOff} />
              </dt>
              <dd className={`text-sm ${MUTED} xl:pt-1.5`}>{meaning}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section
        aria-labelledby="rules-heading"
        className="grid items-start gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]"
      >
        <h2 id="rules-heading" className="display text-2xl sm:text-3xl lg:sticky lg:top-28">
          What keeps it safe and honest
        </h2>
        <ul className="divide-y divide-line border-y border-line">
          {RULES.map((rule) => (
            <li key={rule} className="py-5 text-lg">
              <p className="max-w-[60ch]">{rule}</p>
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="where-heading"
        className="grid items-start gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]"
      >
        <h2 id="where-heading" className="display text-2xl sm:text-3xl lg:sticky lg:top-28">
          Where each part runs
        </h2>
        <dl className="divide-y divide-line border-y border-line">
          {PLACES.map(([name, text]) => (
            <div key={name} className="grid gap-x-8 gap-y-1 py-5 sm:grid-cols-[12rem_minmax(0,1fr)]">
              <dt className="font-semibold">{name}</dt>
              <dd className={MUTED}>{text}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
