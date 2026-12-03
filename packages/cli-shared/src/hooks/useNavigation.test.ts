import { afterEach, expect, test } from 'bun:test';

import { testRender } from '@opentui/react/test-utils';
import { act, createElement } from 'react';

import type { View } from '../app/view';
import { restoreIndex, restoreValue } from '../navigation/navigation-restore';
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
  expect(current().restoredSelection).toEqual(restoreIndex(0));
  act(() => current().pop());
  expect(current().viewStack).toEqual([{ name: 'main-menu' }]);
});

test('restores each view’s selection when unwinding several levels', async () => {
  const current = await mount();

  act(() => current().push({ name: 'github-menu' }, restoreIndex(4)));
  act(() => current().push({ name: 'github-my-prs' }, restoreValue('42')));
  act(() =>
    current().push(
      { name: 'github-pr-detail', repo: 'example/app', prNumber: 42 },
      restoreIndex(2),
    ),
  );
  expect(current().viewStack.map(({ name }) => name)).toEqual([
    'main-menu',
    'github-menu',
    'github-my-prs',
    'github-pr-detail',
  ]);
  expect(current().restoredSelection).toEqual(restoreIndex(0));

  act(() => current().pop());
  expect(current().currentView).toEqual({ name: 'github-my-prs' });
  expect(current().restoredSelection).toEqual(restoreIndex(2));
  act(() => current().pop());
  expect(current().restoredSelection).toEqual(restoreValue('42'));
  act(() => current().pop());
  expect(current().restoredSelection).toEqual(restoreIndex(4));
});

test('uses the first selection when a pushed view supplies none', async () => {
  const current = await mount();

  act(() => current().push({ name: 'github-menu' }));
  act(() => current().pop());
  expect(current().restoredSelection).toEqual(restoreIndex(0));
});

test('reset restores the custom initial view and discards its saved selection', async () => {
  const current = await mount({ name: 'env-tools' });

  act(() => current().push({ name: 'kill-processes' }, restoreIndex(4)));
  act(() => current().reset());
  expect(current().viewStack).toEqual([{ name: 'env-tools' }]);
  expect(current().restoredSelection).toEqual(restoreIndex(0));
});

test('reset can replace the root view before pushing a new one', async () => {
  const current = await mount();

  act(() => {
    current().reset({ name: 'github-menu' });
    current().push({ name: 'github-my-prs' });
  });
  expect(current().viewStack).toEqual([{ name: 'github-menu' }, { name: 'github-my-prs' }]);
});
