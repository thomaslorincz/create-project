import { describe, expect, it } from 'bun:test';
import { bumpFromLabels, bumpVersion, highestBump } from './release.ts';

describe('bumpVersion', () => {
  it('bumps each part and resets the lower ones', () => {
    expect(bumpVersion('0.3.4', 'patch')).toBe('0.3.5');
    expect(bumpVersion('0.3.4', 'minor')).toBe('0.4.0');
    expect(bumpVersion('0.3.4', 'major')).toBe('1.0.0');
  });
});

describe('bumpFromLabels', () => {
  it('reads release labels and defaults to a patch', () => {
    expect(bumpFromLabels(['dependencies'])).toBe('patch');
    expect(bumpFromLabels(['release:minor'])).toBe('minor');
    expect(bumpFromLabels(['release:minor', 'release:major'])).toBe('major');
  });
});

describe('highestBump', () => {
  it('takes the largest bump in the release', () => {
    expect(highestBump(['patch', 'minor', 'patch'])).toBe('minor');
    expect(highestBump(['patch'])).toBe('patch');
  });
});
