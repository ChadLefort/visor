/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { renderHook } from '@testing-library/react';

import { useGreetingPlays } from './greeting';

it('plays the greeting the first time it shows after the page loads, and not after', () => {
  const first = renderHook(() => useGreetingPlays());

  first.rerender();
  expect(first.result.current).toBe(true);
  first.unmount();

  expect(renderHook(() => useGreetingPlays()).result.current).toBe(false);
});
