import { expect, test } from 'bun:test';

import type { CodeLineMatch } from '@visor/shared/code/code';

import { countMatches, pickedFiles, replaceRows, toggledExclusions } from './replace-plan';
import type { MatchRow, ReplaceSpec } from './replace-plan';

const at = (text: string, found: string, path = 'a.ts', line = 1): CodeLineMatch => {
  const start = text.indexOf(found);

  return { path, line, text, ranges: [[start, start + found.length]] };
};

const plain = (query: string, replacement: string): ReplaceSpec => ({
  mode: 'plain',
  query,
  replacement,
});

const regex = (query: string, replacement: string, more = {}): ReplaceSpec => ({
  mode: 'regex',
  query,
  replacement,
  ...more,
});

const nexts = (lines: CodeLineMatch[], spec: ReplaceSpec) =>
  replaceRows(lines, spec).flatMap((row) => (row.kind === 'match' ? [row.next] : []));

test('plain text is taken literally, dollars and all', () => {
  expect(nexts([at('let a = b;', 'b')], plain('b', '$1 $& $$'))).toEqual(['$1 $& $$']);
});

test('a regex fills in its capture groups', () => {
  const line = at('name: alice', 'name: alice');

  expect(nexts([line], regex(String.raw`name: (\w+)`, 'who=$1'))).toEqual(['who=alice']);
  expect(nexts([line], regex(String.raw`(?P<key>\w+): (\w+)`, '$2=$<key>'))).toEqual([
    'alice=name',
  ]);
  expect(nexts([line], regex(String.raw`name: (\w+)`, '$$1'))).toEqual(['$1']);
});

test('a group is filled in from its place on the line, not the first match', () => {
  const text = 'a=1, a=2';

  const lines: CodeLineMatch[] = [
    {
      path: 'a.ts',
      line: 1,
      text,
      ranges: [
        [0, 3],
        [5, 8],
      ],
    },
  ];

  expect(nexts(lines, regex(String.raw`a=(\d)`, 'b=$1'))).toEqual(['b=1', 'b=2']);
});

test('case follows what FFF did, so a lowercase search fills in any case', () => {
  const line = at('Name: Alice', 'Name: Alice');

  expect(nexts([line], regex(String.raw`name: (\w+)`, '$1'))).toEqual(['Alice']);
  expect(nexts([line], regex(String.raw`name: (\w+)`, '$1', { matchCase: true }))).toEqual([
    undefined,
  ]);
  expect(nexts([line], regex(String.raw`(?i)NAME: (\w+)`, '$1'))).toEqual(['Alice']);
});

test('whole word still fills in the same group numbers', () => {
  const line = at('old_name here', 'old_name');

  expect(nexts([line], regex('(old)_name', '$1', { wholeWord: true }))).toEqual(['old']);
});

test('a pattern JavaScript can’t read, or reads differently, gets no guess', () => {
  const rows = replaceRows(
    [at('[[:alpha:]] here', 'here')],
    regex('[[:alpha:]+', '$1 was unfillable'),
  );

  expect(rows.at(-1)).toMatchObject({ kind: 'match', problem: expect.any(String) });
  expect((rows.at(-1) as MatchRow).next).toBeUndefined();
  expect(pickedFiles(rows, new Set())).toEqual([]);
});

test('a line FFF cut short before the match can’t be picked', () => {
  const long: CodeLineMatch = { path: 'a.ts', line: 2, text: 'x'.repeat(512), ranges: [] };
  const rows = replaceRows([long], plain('foo', 'bar'));

  expect(rows.at(-1)).toMatchObject({ problem: expect.stringContaining('too long') });
  expect(pickedFiles(rows, new Set())).toEqual([]);
});

test('a byte order mark in the first line doesn’t shift the match', () => {
  const rows = replaceRows(
    [{ path: 'a.ts', line: 1, text: '﻿const a;', ranges: [[7, 8]] }],
    plain('a', 'b'),
  );

  expect(rows.at(-1)).toMatchObject({ text: 'const a;', start: 6, end: 7 });
});

const twoFiles = () =>
  replaceRows(
    [
      {
        path: 'a.ts',
        line: 1,
        text: 'foo foo',
        ranges: [
          [0, 3],
          [4, 7],
        ],
      },
      at('foo', 'foo', 'b.ts', 3),
    ],
    plain('foo', 'bar'),
  );

test('each match gets a row of its own under its file', () => {
  const rows = twoFiles();

  expect(rows.map(({ id }) => id)).toEqual([
    'file:a.ts',
    'a.ts:1:0',
    'a.ts:1:4',
    'file:b.ts',
    'b.ts:3:0',
  ]);

  const picks = pickedFiles(rows, new Set());

  expect(picks.map(({ path }) => path)).toEqual(['a.ts', 'b.ts']);
  expect(countMatches(picks)).toBe(3);
});

test('matches and whole files go in and out', () => {
  const rows = twoFiles();
  const [file, first, second] = rows;

  if (!file || !first || !second) throw new Error('Expected rows.');

  const oneOut = toggledExclusions(new Set(), first);

  expect(countMatches(pickedFiles(rows, oneOut))).toBe(2);

  const fileOut = toggledExclusions(oneOut, file);

  expect(pickedFiles(rows, fileOut).map(({ path }) => path)).toEqual(['b.ts']);
  expect(countMatches(pickedFiles(rows, toggledExclusions(fileOut, file)))).toBe(3);
  expect(toggledExclusions(toggledExclusions(new Set(), second), second).size).toBe(0);
});
