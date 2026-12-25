import { describe, expect, it } from 'vitest';
import { BUG_FLAGS, parseBugFlags } from './flags.js';

describe('parseBugFlags', () => {
  it.each([undefined, '', '  ', 'none'])('reads %j as no bugs', (raw) => {
    expect(parseBugFlags(raw).size).toBe(0);
  });

  it('reads one flag', () => {
    expect([...parseBugFlags('coupon-not-restored')]).toEqual(['coupon-not-restored']);
  });

  it('reads a list and ignores spaces around names', () => {
    const flags = parseBugFlags(' search-trailing-space , cart-lost-on-refresh ');
    expect([...flags].sort()).toEqual(['cart-lost-on-refresh', 'search-trailing-space']);
  });

  it('knows exactly five planted bugs', () => {
    expect(BUG_FLAGS).toHaveLength(5);
    for (const flag of BUG_FLAGS) expect(parseBugFlags(flag).has(flag)).toBe(true);
  });

  it('refuses an unknown name, so a typo cannot silently mean "no bug"', () => {
    expect(() => parseBugFlags('coupon-not-restord')).toThrow('Unknown bug flag');
  });
});
