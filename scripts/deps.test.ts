import { describe, expect, it } from 'bun:test';
import { candidates, eligibleVersions, groupOf, isBreaking } from './deps.ts';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse('2026-12-01T00:00:00Z');
const daysAgo = (days: number) => new Date(now - days * DAY).toISOString();

describe('isBreaking', () => {
  it('follows caret rules', () => {
    expect(isBreaking('1.2.3', '1.9.0')).toBe(false);
    expect(isBreaking('1.2.3', '2.0.0')).toBe(true);
    expect(isBreaking('0.45.4', '0.45.9')).toBe(false);
    expect(isBreaking('0.45.4', '0.46.0')).toBe(true);
    expect(isBreaking('0.0.3', '0.0.4')).toBe(true);
  });
});

describe('eligibleVersions', () => {
  it('skips prereleases, deprecated and recent versions, highest first', () => {
    const versions = eligibleVersions(
      {
        time: {
          '1.0.0': daysAgo(30),
          '1.1.0': daysAgo(10),
          '1.2.0-beta.1': daysAgo(9),
          '1.2.0': daysAgo(3),
          '1.0.1': daysAgo(20),
        },
        versions: {
          '1.0.0': {},
          '1.0.1': { deprecated: 'broken' },
          '1.1.0': {},
          '1.2.0-beta.1': {},
          '1.2.0': {},
        },
      },
      now,
    );

    expect(versions).toEqual(['1.1.0', '1.0.0']);
  });
});

describe('candidates', () => {
  it('separates the newest compatible version from a newer major', () => {
    expect(candidates('4.1.0', ['5.0.1', '5.0.0', '4.3.2', '4.1.0'])).toEqual({
      minor: '4.3.2',
      major: '5.0.1',
    });
  });

  it('finds nothing when the current version is the newest', () => {
    expect(candidates('4.3.2', ['4.3.2', '4.1.0'])).toEqual({
      minor: undefined,
      major: undefined,
    });
  });
});

describe('groupOf', () => {
  it('groups packages that move together and names the rest after the package', () => {
    expect(groupOf('react-dom')).toBe('react');
    expect(groupOf('@types/node')).toBe('types-node');
    expect(groupOf('hono')).toBe('hono');
  });
});
