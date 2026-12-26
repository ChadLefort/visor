import { expect, it, setSystemTime, spyOn } from 'bun:test';

import { createLaunchClaims } from './launch-claims';

const ORIGIN = 'http://127.0.0.1:3141';

it('signs in with a claim until 30 seconds have passed', () => {
  const start = performance.now();
  const now = spyOn(performance, 'now').mockImplementation(() => start);

  try {
    const claims = createLaunchClaims(ORIGIN);
    const { claim } = claims.issue('device');
    const { claim: late } = claims.issue('late device');

    now.mockImplementation(() => start + 29_999);
    expect(claims.contains(claim)).toBe(true);
    expect(claims.consume(claim)).toBe('device');

    now.mockImplementation(() => start + 30_000);
    expect(claims.contains(late)).toBe(false);
    expect(claims.consume(late)).toBeNull();
  } finally {
    now.mockRestore();
  }
});

it('still signs in after the wall clock jumps a minute', () => {
  const claims = createLaunchClaims(ORIGIN);
  const { claim } = claims.issue('device');

  try {
    setSystemTime(new Date(Date.now() + 60_000));

    expect(claims.contains(claim)).toBe(true);
    expect(claims.consume(claim)).toBe('device');
  } finally {
    setSystemTime();
  }
});
