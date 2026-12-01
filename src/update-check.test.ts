import { describe, expect, it } from 'bun:test';
import { isOutdated } from './update-check.ts';

describe('isOutdated', () => {
  it('is true only when a newer version is published', () => {
    expect(isOutdated('0.3.0', '0.4.0')).toBe(true);
    expect(isOutdated('0.4.0', '0.4.0')).toBe(false);
    expect(isOutdated('0.5.0', '0.4.0')).toBe(false);
    expect(isOutdated('0.3.0', undefined)).toBe(false);
  });
});
