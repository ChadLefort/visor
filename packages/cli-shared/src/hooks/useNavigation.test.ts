import { afterEach, expect, test } from 'bun:test';

import { testRender } from '@opentui/react/test-utils';
import { act, createElement } from 'react';

import type { View } from '../app/view';
import { useNavigation } from './useNavigation';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) act(cleanup);
});

const mount = async (initial?: View) => {
  const state: { navigation?: ReturnType<typeof useNavigation> } = {};
  const keep = (navigation: typeof state.navigation) => (state.navigation = navigation);

  const Probe = () => {
    keep(useNavigation(initial));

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

  expect(current().currentView).toEqual({ name: 'main-menu' });
  act(() => current().pop());
  expect(current().viewStack).toEqual([{ name: 'main-menu' }]);
});

test('going back keeps what each page had picked, and opening one again starts it over', async () => {
  const current = await mount();
  const pick = (row: string) => current().page.getState().pick('list', row);
  const picked = () => current().page.getState().picks['list'];

  pick('usage');
  act(() => current().push({ name: 'github' }));
  pick('pull 42');
  act(() => current().push({ name: 'github-pr-detail', repo: 'example/app', prNumber: 42 }));
  expect(picked()).toBeUndefined();

  act(() => current().pop());
  expect(current().currentView).toEqual({ name: 'github' });
  expect(picked()).toBe('pull 42');
  act(() => current().pop());
  expect(picked()).toBe('usage');

  act(() => current().push({ name: 'github' }));
  expect(picked()).toBeUndefined();
});

test('reset goes back to the view it opened with, with nothing picked', async () => {
  const current = await mount({ name: 'worktrees' });

  current().page.getState().pick('list', 'login-path');
  act(() => current().push({ name: 'tools' }));
  act(() => current().reset());
  expect(current().viewStack).toEqual([{ name: 'worktrees' }]);
  expect(current().page.getState().picks).toEqual({});
});

test('reset can replace the root view before pushing a new one', async () => {
  const current = await mount();

  act(() => {
    current().reset({ name: 'section-menu', section: 'github' });
    current().push({ name: 'github' });
  });
  expect(current().viewStack).toEqual([
    { name: 'section-menu', section: 'github' },
    { name: 'github' },
  ]);
});
