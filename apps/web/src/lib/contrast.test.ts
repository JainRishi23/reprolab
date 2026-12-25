import { describe, expect, it } from 'vitest';
import { contrastRatio, luminance, parseHex, readTokens } from './contrast';

describe('parseHex', () => {
  it('reads six-digit and three-digit colours', () => {
    expect(parseHex('#1D46C9')).toEqual([29, 70, 201]);
    expect(parseHex('#fff')).toEqual([255, 255, 255]);
  });

  it('refuses anything that is not a hex colour', () => {
    expect(() => parseHex('blue')).toThrow();
    expect(() => parseHex('#12345')).toThrow();
  });
});

describe('contrastRatio', () => {
  it('gives 21 for black on white and 1 for a colour on itself', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#336699', '#336699')).toBeCloseTo(1, 5);
  });

  it('does not depend on the order', () => {
    expect(contrastRatio('#123456', '#fedcba')).toBeCloseTo(contrastRatio('#fedcba', '#123456'), 10);
  });

  it('matches a published value', () => {
    // #767676 on white is the well-known lightest grey that passes 4.5:1.
    expect(contrastRatio('#767676', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#777777', '#ffffff')).toBeLessThan(4.5);
  });

  it('ranks luminance from black to white', () => {
    expect(luminance('#000')).toBe(0);
    expect(luminance('#fff')).toBeCloseTo(1, 5);
  });
});

describe('readTokens', () => {
  const css = `
    :root {
      --bg: #F3F5F9;
      --ink: #131C2E;
    }
    :root.dark {
      --bg: #0E1524;
    }
  `;

  it('reads one block and not its neighbour', () => {
    expect(readTokens(css, ':root')).toEqual({ bg: '#F3F5F9', ink: '#131C2E' });
    expect(readTokens(css, ':root.dark')).toEqual({ bg: '#0E1524' });
  });

  it('fails loudly when the block is missing', () => {
    expect(() => readTokens(css, '.missing')).toThrow();
  });
});
