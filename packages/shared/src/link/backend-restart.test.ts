import { expect, test } from 'bun:test';

import { backendNote, bootState, canRestart, restartOrder, restartSkip } from './backend-restart';
import cases from './backend-restart.fixtures.json';

test.each(cases.notes)('$name reads "$note"', ({ note, ...input }) => {
  expect(backendNote({ ...input, read: input.read as 'loading' | 'failed' | 'read' })).toBe(note);
});

test.each(cases.canRestart)('$name: can restart $can', ({ backend, can }) => {
  expect(canRestart(backend)).toBe(can);
});

test.each(cases.skips)('$name', ({ backend, skip }) => {
  expect<string | undefined>(restartSkip(backend)).toBe(skip);
});

test.each(cases.orders)('$name', ({ urls, self, order }) => {
  expect(restartOrder(urls, self)).toEqual(order);
});

test.each(cases.boots)('$name is $state', ({ boot, before, state, error }) => {
  expect<object>(bootState(boot, before)).toEqual(error ? { state, error } : { state });
});
