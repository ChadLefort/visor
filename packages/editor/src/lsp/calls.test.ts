import { expect, it } from 'bun:test';

import type { EditorView } from '@codemirror/view';

import { findCalls } from './calls';
import type { CallDirection, CallItem } from './calls';

const place = (line: number, character = 0) => ({ line, character });

const range = (line: number, character = 0) => ({
  start: place(line, character),
  end: place(line),
});

const item = (name: string, path: string, line = 0, kind = 12): CallItem => ({
  name,
  kind,
  uri: `file:///repo/${path}`,
  range: range(line),
  selectionRange: range(line, 4),
});

const callsWhen = (found: unknown[], direction: CallDirection) => {
  const client = { sync: () => {}, request: async () => found };
  const view = { plugin: () => ({ client }) };

  return findCalls(view as unknown as EditorView, '/repo', item('here', 'src/here.ts'), direction);
};

it('has a row for each place something’s called from', async () => {
  const rows = await callsWhen(
    [{ from: item('run', 'src/a.ts'), fromRanges: [range(2, 3), range(8, 5)] }],
    'incoming',
  );

  expect(rows.map(({ path, line, column, text }) => [path, line, column, text])).toEqual([
    ['src/a.ts', 3, 4, 'function run'],
    ['src/a.ts', 9, 6, 'function run'],
  ]);
});

it('calls the file itself the top level rather than naming its whole path', async () => {
  const [row] = await callsWhen(
    [{ from: item('/repo/src/a.ts', 'src/a.ts', 0, 2), fromRanges: [range(4)] }],
    'incoming',
  );

  expect(row?.text).toBe('module top level');
});

it('goes to where what’s called is named, once however often it’s called', async () => {
  const helper = item('helper', 'src/b.ts', 6);

  const rows = await callsWhen(
    [
      { to: helper, fromRanges: [range(1)] },
      { to: helper, fromRanges: [range(2)] },
    ],
    'outgoing',
  );

  expect(rows.map(({ path, line, column }) => [path, line, column])).toEqual([['src/b.ts', 7, 5]]);
});

it('leaves out what’s outside the directory', async () => {
  const outside: CallItem = { ...item('log', 'x'), uri: 'file:///elsewhere/lib.d.ts' };

  expect(await callsWhen([{ to: outside, fromRanges: [] }], 'outgoing')).toEqual([]);
  expect(await callsWhen([{ from: outside, fromRanges: [range(1)] }], 'incoming')).toEqual([]);
});
