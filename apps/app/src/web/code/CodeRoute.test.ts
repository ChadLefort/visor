import { expect, test } from 'bun:test';

import { stepRouterHistory } from './hooks';

const fakeHistory = (index: number, length: number) => {
  const calls: string[] = [];

  return {
    calls,
    history: {
      length,
      location: {
        href: '/code',
        pathname: '/code',
        search: '',
        hash: '',
        state: { __TSR_index: index },
      },
      canGoBack: () => index > 0,
      back: () => calls.push('back'),
      forward: () => calls.push('forward'),
    },
  };
};

test('stepRouterHistory goes back only when router or browser history has an earlier entry', () => {
  const atStart = fakeHistory(0, 1);

  expect(stepRouterHistory(atStart.history, 'back', 1)).toBe(false);
  expect(atStart.calls).toEqual([]);

  expect(stepRouterHistory(atStart.history, 'back', 2)).toBe(true);
  expect(atStart.calls).toEqual(['back']);

  const inside = fakeHistory(1, 2);

  expect(stepRouterHistory(inside.history, 'back', 1)).toBe(true);
  expect(inside.calls).toEqual(['back']);
});

test('stepRouterHistory goes forward only when there is a later entry in router history', () => {
  const atTip = fakeHistory(1, 2);

  expect(stepRouterHistory(atTip.history, 'forward', 2)).toBe(false);
  expect(atTip.calls).toEqual([]);

  const beforeTip = fakeHistory(1, 3);

  expect(stepRouterHistory(beforeTip.history, 'forward', 3)).toBe(true);
  expect(beforeTip.calls).toEqual(['forward']);
});
