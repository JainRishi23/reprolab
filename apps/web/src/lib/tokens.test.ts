import { describe, expect, it } from 'vitest';
// The real stylesheet, as text. Vite's "?raw" gives the file without running it.
import css from '../index.css?raw';
import { contrastRatio, readTokens } from './contrast';

/**
 * The colour tokens are the design system's palette. These tests are the
 * accessibility gate for it: every pair of colours the site puts text on must
 * reach WCAG AA, in the light theme and in the dark theme.
 */
const THEMES = [
  { name: 'light', tokens: readTokens(css, ':root') },
  { name: 'dark', tokens: readTokens(css, ':root.dark') },
];

/** [text colour, background colour]. Each pair is used somewhere on the site. */
const TEXT_PAIRS: [string, string][] = [
  ['ink', 'bg'],
  ['ink', 'surface'],
  ['ink', 'sunken'],
  ['ink', 'brand-soft'],
  ['ink', 'good-soft'],
  ['ink', 'bad-soft'],
  ['ink', 'warn-soft'],
  ['ink-2', 'bg'],
  ['ink-2', 'surface'],
  ['ink-2', 'sunken'],
  ['brand', 'bg'],
  ['brand', 'surface'],
  ['brand', 'brand-soft'],
  ['on-brand', 'brand'],
  ['on-brand', 'brand-strong'],
  ['good', 'bg'],
  ['good', 'surface'],
  ['good', 'good-soft'],
  ['bad', 'bg'],
  ['bad', 'surface'],
  ['bad', 'bad-soft'],
  ['warn', 'bg'],
  ['warn', 'surface'],
  ['warn', 'warn-soft'],
  // Text on the plum bench, and on its pressed rows.
  ['on-field', 'field'],
  ['on-field', 'field-deep'],
  ['on-field-2', 'field'],
  ['on-field-2', 'field-deep'],
  // The picked step and the play button.
  ['field', 'accent'],
  ['field', 'on-field'],
];

/** Shapes that carry meaning without text: control borders, empty proof cells. */
const SHAPE_PAIRS: [string, string][] = [
  ['line-strong', 'bg'],
  ['line-strong', 'surface'],
  ['good', 'surface'],
  ['bad', 'surface'],
  ['warn', 'surface'],
  ['brand', 'surface'],
];

function colour(tokens: Record<string, string>, name: string): string {
  const value = tokens[name];
  if (value === undefined) throw new Error(`Token --${name} is not defined`);
  return value;
}

describe('colour tokens', () => {
  it('defines the same tokens in both themes', () => {
    const [light, dark] = THEMES;
    expect(Object.keys(dark?.tokens ?? {}).sort()).toEqual(Object.keys(light?.tokens ?? {}).sort());
    expect(Object.keys(light?.tokens ?? {}).length).toBeGreaterThan(10);
  });

  for (const theme of THEMES) {
    describe(`${theme.name} theme`, () => {
      it.each(TEXT_PAIRS)('text --%s on --%s reaches 4.5:1', (text, background) => {
        const ratio = contrastRatio(colour(theme.tokens, text), colour(theme.tokens, background));
        expect(ratio, `${text} on ${background} is ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      });

      it.each(SHAPE_PAIRS)('shape --%s on --%s reaches 3:1', (shape, background) => {
        const ratio = contrastRatio(colour(theme.tokens, shape), colour(theme.tokens, background));
        expect(ratio, `${shape} on ${background} is ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
      });
    });
  }
});
