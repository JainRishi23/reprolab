# Design system

How the ReproLab site looks, and why. Written on 2026-12-25, when the site was
redesigned. Read this before changing a page, so the site keeps one look.

The code for everything here is in three places:

- `apps/web/src/index.css`: the tokens (colours, type, radii)
- `apps/web/src/components/ui.tsx`: the building blocks
- `apps/web/src/components/ProofGrid.tsx`: the proof grid

## The idea

The site is a **lab report**, not a dashboard. A lab report exists to show that
a result was earned by evidence. That is also what this product does: a bug
counts as reproduced only when six real test runs say so.

One picture carries that idea. It is called the **proof grid**:

```
Bug on    [x] [x] [x]     the test, with the bug switched on:  must fail 3 of 3
Bug off   [v] [v] [v]     the same test, with the bug off:     must pass 3 of 3
```

The proof grid is the one bold thing in the design. It appears in the logo, as
the opening figure on the home page (drawn from the real recorded run), and as
the verdict on every run. Everything around it is kept quiet on purpose.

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
| `bg` | `#f3f5f9` | `#0e1524` | the page |
| `surface` | `#ffffff` | `#161f33` | panels, the top bar |
| `sunken` | `#e8ecf3` | `#0a101c` | code, disabled buttons |
| `line` | `#d3dae6` | `#2b3853` | hairlines |
| `line-strong` | `#7c889d` | `#7484a3` | borders that must be seen |
| `ink` | `#131c2e` | `#e8ecf4` | main text |
| `ink-2` | `#485468` | `#a7b2c8` | quieter text |
| `brand` | `#1d46c9` | `#94b1ff` | links, the one main button |
| `good` | `#0b6a44` | `#63d6a0` | a test run that passed |
| `bad` | `#b0241c` | `#ff9584` | a test run that failed on its assertion |
| `warn` | `#844600` | `#f3b657` | a run that broke, a warning |

Each of `brand`, `good`, `bad` and `warn` also has a `-soft` tint for
backgrounds.

Three decisions worth knowing:

1. **The brand colour is not green.** Green and red mean "passed" and "failed".
   If the brand were green, a green button would look like a success message.
   So the brand is cobalt blue, and green and red are kept for test results
   only.
2. **The dark theme is navy, not black.** It is the same ink as the light
   theme's text, turned into a background. The two themes read as one design.
3. **Contrast is checked by a test, not by eye.**
   `apps/web/src/lib/tokens.test.ts` reads `index.css` and fails if any text
   colour is below 4.5:1 on a background it is used on, or any meaningful shape
   is below 3:1. It checks 30 pairs in each theme. A colour change that hurts
   readability cannot be merged.

Colour is never the only signal. A status always has an icon with its own shape
and a word. Each proof grid cell has a cross, a tick, a mark, or is an empty
dashed box.

## Type

- **IBM Plex Sans** for everything. It was drawn for technical documents, which
  suits a lab report. One family, three weights: 400, 500, 600.
- **IBM Plex Mono** only for things that really are code or identifiers: the
  generated test, a run id, a model name, a network path. Not for labels.
- The font files ship with the site (`@fontsource`, open-source licence). No
  request goes to a font service, which is better for privacy and for speed.

The scale has nine sizes from 13 px to 52 px, each about 1.2 times the last.
Body text is 16 px. Text lines stop at about 68 characters (`MEASURE` in
`ui.tsx`). Headings wrap into lines of even length.

Headings and buttons use sentence case ("Start a live run"). Vercel's
guidelines ask for Title Case. This project chose sentence case because its
rule is plain, simple English.

## Space, shape and depth

- Spacing uses Tailwind's 4 px scale.
- **Three radii, by size of the thing**: 3 px for a proof grid cell, 6 px for a
  control, 12 px for a panel. Not one radius on everything.
- **One shadow**, only on the home page's opening figure. Panels are separated
  by a hairline border, not by shadows.
- A panel holds one object: a verdict, a table, a list. Plain text sections on
  "How it works" are not boxed, so the page is not a wall of identical cards.

## Building blocks

All in `apps/web/src/components/ui.tsx`.

| Block | What it is | Rule |
|---|---|---|
| `buttonClass('primary')` | The filled button | **One per screen.** On the home page it is "Watch a recorded run", because a recording always works and live runs are limited to about two a day. |
| `buttonClass('secondary')` | The outlined button | Every other action |
| `LINK` | A text link | Always underlined |
| `Panel`, `PanelHeading` | A bordered surface | One object per panel |
| `PageHeader` | Page title and one or two sentences | The title takes keyboard focus after a page change |
| `Badge`, `StatusBadge` | A status word with an icon | Never colour alone |
| `Callout` | A message that must be noticed | "Recorded run", a problem, a limit |
| `EmptyState` | Nothing to show yet | Says what to do next |
| `StatusLine` | "Loading…" | Announced to screen readers |
| `ProofGrid` | The six test runs | Has one sentence for screen readers |

Every button and link that can be tapped is at least 44 px tall.

## Layout

- The page is at most 72 rem wide.
- **Home**: text on the left, the proof grid figure on the right. On a phone
  the figure goes under the text.
- **A run**: two columns on a wide screen. Left: the verdict, then the
  timeline and the evidence. Right: the bug report, the progress, the plan and
  the facts. On a phone it is one column in this order: the result (or the
  progress while running), the report and plan, then the long timeline. The
  markup is in that same order, so the keyboard and screen readers follow what
  the eye sees.
- **Run history and Benchmark**: a table on a wide screen, a list of small blocks on a
  phone. No sideways scrolling.

## Motion

One moment of motion: on the home page, the six cells of the proof grid fill
in one after another. Everything else moves only in answer to an action
(a hover, a press), or shows that something is in progress (the pulsing dot on
a running stage). All of it stops when the visitor's system asks for reduced
motion.

## What was checked, and how

Checked in a real browser on 2026-12-25, at 375 px (phone) and 1280 px, in the
light and dark themes:

| Check | Result |
|---|---|
| Sideways scrolling at 375 px | None on any page |
| Tap targets under 44 px | None, apart from the skip link, which is hidden until it has focus |
| Pages with more or fewer than one `h1` | None |
| Skipped heading levels | None |
| Images without alt text, controls without a name | None |
| Text contrast | 30 pairs per theme pass, by test |
| A live run from "Queued" to "Passed" | Watched with a local deployment check |

Not checked: a real screen reader (NVDA or VoiceOver), and a zoom to 200%.
Automated checks find only part of the problems, so these two are still worth
doing by hand.

## Where the guidance came from

The redesign followed five skills, installed in `.claude/skills/` (local only,
not in git). Each file was read in full before it was installed.

| Skill | Publisher | Used for |
|---|---|---|
| `frontend-design` | Anthropic | The direction: one idea, chosen typeface and palette, restraint |
| `design-system` | Anthropic | Tokens, components, this document |
| `accessibility-review` | Anthropic | The WCAG 2.1 AA checklist |
| `design-critique` | Anthropic | Reviewing each page after it was built |
| `web-design-guidelines` | Vercel | Focus, touch, motion, typography and layout rules |

`ui-ux-pro-max` was asked for but not installed. It is a community project and
its skill works by running about 250 KB of its own Python scripts. Scripts from
an unverified publisher were not run on this computer. Its published rule list
was read as reference, and most of its rules match the ones above.
