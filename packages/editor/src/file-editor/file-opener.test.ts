import { expect, test } from 'bun:test';

import { createEditorNavigation } from './file-opener';

test('opening a location carries its column only to that path and line', () => {
  const navigation = createEditorNavigation();
  const opened: unknown[] = [];

  navigation.connect({
    files: () => [],
    open: (...place) => {
      opened.push(place);

      return true;
    },
  });
  expect(navigation.openFile('src/a.ts', 3, 7)).toBe(true);
  expect(opened).toEqual([['src/a.ts', 3]]);
  expect(navigation.arrivalColumn('src/a.ts', 3)).toBe(7);
  expect(navigation.arrivalColumn('src/b.ts', 3)).toBe(1);
  expect(navigation.openFile('src/b.ts')).toBe(true);
});

test('each host owns its connection and an old cleanup cannot clear a newer one', () => {
  const first = createEditorNavigation();
  const second = createEditorNavigation();
  const old = first.connect({ open: () => false, files: () => ['old'] });
  const latest = first.connect({ open: () => true, files: () => ['new'] });

  old();
  expect(first.listedFiles()).toEqual(['new']);
  expect(first.openFile('new')).toBe(true);
  expect(second.openFile('new')).toBe(false);
  latest();
  expect(first.listedFiles()).toEqual([]);
});

test('stepHistory forwards to the connected host and defaults to false', () => {
  const navigation = createEditorNavigation();
  const steps: string[] = [];

  expect(navigation.stepHistory('back')).toBe(false);

  const disconnect = navigation.connect({
    open: () => false,
    files: () => [],
    stepHistory: (direction) => {
      steps.push(direction);

      return direction === 'back';
    },
  });

  expect(navigation.stepHistory('back')).toBe(true);
  expect(navigation.stepHistory('forward')).toBe(false);
  expect(steps).toEqual(['back', 'forward']);
  disconnect();
  expect(navigation.stepHistory('back')).toBe(false);
});
