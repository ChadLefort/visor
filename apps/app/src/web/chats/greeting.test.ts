/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { renderHook } from '@testing-library/react';

import { QUIET_START } from '~/web/pwa/launch-protocol';
import { markSwitched } from '~/web/pwa/launch-protocol.fixture';

import { useGreetingPlays } from './greeting';

it('shows the greeting typed on a page a switch opened or another instance frames', () => {
  markSwitched();

  const switched = renderHook(() => useGreetingPlays());

  switched.rerender();
  expect(switched.result.current).toBe(false);
  switched.unmount();
  delete document.documentElement.dataset[QUIET_START];
});

it('plays the greeting the first time it shows after the page loads, and not after', () => {
  const first = renderHook(() => useGreetingPlays());

  first.rerender();
  expect(first.result.current).toBe(true);
  first.unmount();

  expect(renderHook(() => useGreetingPlays()).result.current).toBe(false);
});
