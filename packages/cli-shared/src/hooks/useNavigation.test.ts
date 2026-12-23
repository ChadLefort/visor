import { afterEach, expect, test } from 'bun:test';

import { testRender } from '@opentui/react/test-utils';
import { act, createElement } from 'react';

import type { View } from '../app/view';
import { useNavigation } from './useNavigation';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) act(cleanup);
});

const HOME: View = { name: 'main-menu' };

const mount = async () => {
  const state: { navigation?: ReturnType<typeof useNavigation> } = {};
  const keep = (navigation: typeof state.navigation) => (state.navigation = navigation);

  const Probe = () => {
    keep(useNavigation(HOME));

    return null;
  };

  const { renderer } = await testRender(createElement(Probe), { width: 1, height: 1 });

  cleanups.push(() => renderer.destroy());

  return () => {
    if (!state.navigation) throw new Error('Navigation hook did not render');

    return state.navigation;
  };
};

test('starts at the initial view and keeps it when going back from the root', async () => {
  const current = await mount();

  act(() => current().pop());
  expect(current().entry.view).toEqual(HOME);
  expect(current().depth).toBe(1);
});

test('going back keeps what each page had picked, and opening one again starts it over', async () => {
  const current = await mount();
  const pick = (row: string) => current().entry.page.getState().pick('list', row);
  const picked = () => current().entry.page.getState().picks['list'];

  pick('usage');
  act(() => current().push({ name: 'github' }));
  pick('pull 42');
  act(() => current().push({ name: 'github-pr-detail', repo: 'example/app', prNumber: 42 }));
  expect(picked()).toBeUndefined();

  act(() => current().pop());
  expect(current().entry.view).toEqual({ name: 'github' });
  expect(picked()).toBe('pull 42');
  act(() => current().pop());
  expect(picked()).toBe('usage');

  act(() => current().push({ name: 'github' }));
  expect(picked()).toBeUndefined();
});

test('reset starts over from another view, which can hold a new one right away', async () => {
  const current = await mount();

  act(() => current().push({ name: 'tools' }));
  act(() => {
    current().reset({ name: 'github' });
    current().push({ name: 'github-pr-detail', repo: 'example/app', prNumber: 42 });
  });
  expect(current().depth).toBe(2);
  act(() => current().pop());
  expect(current().entry.view).toEqual({ name: 'github' });
});
