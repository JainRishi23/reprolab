# Design system

How the ReproLab site looks, and why. Written on 2026-12-25 and updated the same
day for the second redesign. Read this before changing a page, so the site keeps one look.

The code for everything here is in four places:

- `apps/web/src/index.css`: the tokens (colours, type, radii)
- `apps/web/src/components/ui.tsx`: the building blocks
- `apps/web/src/components/ProofGrid.tsx`: the proof grid
- `apps/web/src/components/RunPlayer.tsx`: the replay

## The idea

The site is a **lab report**, not a dashboard. A lab report exists to show that
a result was earned by evidence. That is also what this product does: a bug
counts as reproduced only when six real test runs say so.

One picture carries that idea. It is called the **proof grid**:

```
Failed 3 of 3   With the bug       (x) (x) (x)
Passed 3 of 3   Without the bug    (v) (v) (v)
```

The proof grid is in the logo and is the verdict on every run.

Around it is the **replay** (`RunPlayer`): the browser on one side and the steps
on the other, on one deep plum area called the bench. On the home page it plays
the real recorded run by itself, once, and ends with the proof grid. So the
first thing a visitor sees is the product working, not a description of it. The
same replay shows the steps on every run page. While a run is live it follows
the newest step.

The bench is the one bold thing in the design. Everything else is kept quiet.

## What was wrong before

The first version worked, but an audit on 2026-12-25 found:

| Problem | Measured |
|---|---|
| It looked like a default: near-black page, one bright green accent, every section an identical card. The verdict looked like every other box. | - |
| Small grey text was hard to read in the dark theme | about 4.1:1, the standard is 4.5:1 |
| Menu links and the theme button were too small to tap | 32 to 34 px tall, the guideline is 44 px |
| Text lines were too long to read comfortably | about 110 characters, the guideline is under 80 |
| On a phone the menu wrapped onto two rows, and the history table needed sideways scrolling | - |

## Colour

Every colour is a token in `index.css`. Components never use a raw colour.

| Token | Light | Dark | Used for |
|---|---|---|---|
| `bg` | `#f8f5f7` | `#160e14` | the page and the top bar |
| `surface` | `#ffffff` | `#241822` | panels |
| `sunken` | `#eee7ec` | `#0f090e` | quiet areas, code, disabled buttons |
| `line` | `#e1d7de` | `#3c2c38` | hairlines |
| `line-strong` | `#8b7a86` | `#8f7c89` | borders that must be seen |
| `ink` | `#24141f` | `#f5eef2` | main text |
| `ink-2` | `#63525e` | `#bfadb9` | quieter text |
| `brand` | `#7b2358` | `#deb3c8` | links, the main button, the current page |
| `field` | `#3e1433` | `#4a1a3e` | the plum bench |
| `accent` | `#f0d3c0` | `#f0d3c0` | the picked step and the play button on the bench |
| `field-deep` | `#572349` | `#642b55` | a hovered step on the bench |
| `on-field` | `#fff9f5` | `#fff9f5` | text on the bench |
| `on-field-2` | `#dcc5d3` | `#dcc5d3` | quieter text on the bench |
| `good` | `#0d6647` | `#6cd3a3` | a test run that passed |
| `bad` | `#b3261e` | `#ff9c8c` | a test run that failed on its assertion |
| `warn` | `#7a4a00` | `#efbb66` | a run that broke, a warning |

Each of `brand`, `good`, `bad` and `warn` also has a `-soft` tint for
backgrounds.

Three decisions worth knowing:

1. **The palette is plum, rose champagne and mauve neutrals.** Plum is the one
   brand hue: links, the main button and the bench. Champagne appears only on the
   bench. The greys carry a little of the plum, so everything belongs together.
   Green, red and amber are kept for test results only, and plum is far enough
   from all three in hue that it is never read as one of them.
2. **The dark theme is a very dark plum, not black.** Raised areas are lighter,
   and the brand colour is paler and softer, so it does not glare.
3. **Contrast is checked by a test, not by eye.**
   `apps/web/src/lib/tokens.test.ts` reads `index.css` and fails if any text
   colour is below 4.5:1 on a background it is used on, or any meaningful shape
   is below 3:1. It checks 36 pairs in each theme. A colour change that hurts
   readability cannot be merged.

Colour is never the only signal. A status always has an icon with its own shape
and a word. Each mark in the proof
grid is a round soft tint with a cross, a tick or an exclamation mark, or an empty
dashed ring. The result is also written next to it: "Failed 3 of 3".

## Type

- **Mona Sans** for everything. It is GitHub's own open-source typeface, and
  every run happens on GitHub. Titles use its wide cut (the `display` class),
  text uses its normal cut. Both are in one variable font file.
- **JetBrains Mono** only for things that really are code or identifiers: the
  generated test, a run id, a model name, a network path. Not for labels.
- The font files ship with the site (`@fontsource-variable`, open-source
  licence). No request goes to a font service.

The scale goes from 13 px to 72 px. Body text is 16 px. Text lines stop at about
68 characters (`MEASURE` in `ui.tsx`). Headings wrap into lines of even length.

Headings and buttons use sentence case ("Start a live run"). Vercel's
guidelines ask for Title Case. This project chose sentence case because its
rule is plain, simple English.

## Space, shape and depth

- Spacing uses Tailwind's 4 px scale.
- **Three radii, by size of the thing**: 10 px for a
  control, 20 px for a panel, 28 px for the bench and other full-width areas.
- **One shadow**, only on the browser window that floats on the bench. Panels
  are separated by their own colour, not by borders or shadows.
- A list of things is set as rows with hairlines, not as a wall of cards.

## Building blocks

All in `apps/web/src/components/ui.tsx`.

| Block | What it is | Rule |
|---|---|---|
| `buttonClass('primary')` | The filled plum button | One per group. The bug reports open one at a time, so only one "Reproduce this bug" shows. |
| `buttonClass('secondary')` | The outlined button | Every other action |
| `LINK` | A text link | Always underlined |
| `Panel`, `PanelHeading` | A bordered surface | One object per panel |
| `PageHeader` | Page title and one or two sentences | The title takes keyboard focus after a page change |
| `Badge`, `StatusBadge` | A status word with an icon | Never colour alone |
| `Callout` | A message that must be noticed | "Recorded run", a problem, a limit |
| `EmptyState` | Nothing to show yet | Says what to do next |
| `StatusLine` | "Loading…" | Announced to screen readers |
| `RunPlayer` | A run played back step by step | Always has a pause button. Never starts by itself with "reduce motion". |
| `ProofGrid` | The six test runs | Has one sentence for screen readers |

Every button and link that can be tapped is at least 44 px tall.

## Layout

- The page is at most 80 rem wide.
- **Menu**: in the top bar on a wide screen, at the bottom on a phone, where a
  thumb can reach it. It is one menu in the markup, moved with CSS.
- **Home**: the title, then the replay, then the bug reports. The reports use the
  browser's own `<details>` element, so they need no JavaScript to open.
- **A run**: the report, the verdict, the replay, the test and the plan, then the
  evidence. The markup is in that same order on every screen size.
- **Run history**: a table on a wide screen, small blocks on a phone. A whole row
  can be clicked.
- **Benchmark**: a table on a wide screen, small blocks below that, so nothing
  scrolls sideways. Until it has been run, it shows empty places and no numbers.

## Motion

- The home page replay plays once, when half of it is on screen.
- **Nothing jumps.** Captions, screenshots and icons that take turns are all on
  the page already, in one place. The longest caption sets the height.
- A new screenshot fades in over the old one, which stays solid until it is
  covered. The champagne bar slides, and text changes colour at its edge.
- A report opens in 300 ms. Moving between pages, and changing the theme, is one
  fade of the whole page (the View Transitions API). Browsers without it change
  at once. If a fade is cut short, for example by turning a phone, the page
  still changes and only the fade is skipped.
- While something loads, its place is held at its real size.
- With "reduce motion" on, the replay waits for a click and nothing slides.

Measured with a slow connection at 390 px and 1280 px: the layout shift score is
0.001 or less on every page (0.1 or less is "good"). On phones it was up to 0.2.

## What was checked, and how

Checked on 2026-12-25 in a real browser (Chromium, driven by a Playwright
script), against the production build, at 320, 375, 768 and 1280 px, each in
the light and the dark theme. That is 7 pages x 4 widths x 2 themes = 56 page
views.

| Check | Result |
|---|---|
| Sideways scrolling | None on any page at any width |
| Tap targets under 44 px | None, apart from the skip link, which is hidden until it has focus |
| Pages with more or fewer than one `h1` | None |
| Skipped heading levels | None |
| Images without alt text, controls without a name | None |
| Errors in the console, failed requests | None |
| Text contrast | 36 pairs per theme pass, by test |
| The replay: starts by itself, pick a step, play, pause, verdict | Works |
| The replay with "reduce motion" on | Waits for a click |
| Bug reports open one at a time | Works |
| Theme switch: colours, top bar colour, remembered choice | Works |
| Moving between pages: address, title, keyboard focus, back button | Works |
| A live deployment check, from Queued to Passed, with its screenshot | Works |
| The history list, and a run that does not exist | Works |

This check found three faults, all fixed: a replay button label in the wrong
word order, two links on the empty history page that were too small to tap,
and an error in the console when a page fade was cut short by resizing the
window. The last one has its own test (`transition.test.ts`).

Not checked: a real screen reader (NVDA or VoiceOver), a zoom to 200%, and
browsers other than Chromium. Automated checks find only part of the
problems, so these are still worth doing by hand.

The looks for a flaky run and a failed run were checked by the author of this
redesign with stand-in server answers. This check did not repeat that. It
saw the queued, running and passed states with a real local run.

## Where the guidance came from

| Source | Used for |
|---|---|
| `anthropics/skills`: `frontend-design` | One idea from the subject, one bold place, avoiding default looks |
| `emilkowalski/skills`: `emil-design-eng` | What may move, how fast, the press feedback |
| `jakubkrehel/skills`: `better-typography`, `-layout`, `-colors`, `-ui`, `-motion`, `-interface` | Exact values and the review checklist |
| `codeswithroh/tastemaker` | The checklist against generic pages |
