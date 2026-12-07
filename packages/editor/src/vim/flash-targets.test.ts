import { describe, expect, test } from 'bun:test';

import { Text } from '@codemirror/state';

import { flashTargets } from './flash-targets';

const doc = (...lines: string[]) => Text.of(lines);

const all = (text: Text) => [{ from: 0, to: text.length }];

const labelAt = (text: Text, pattern: string, cursor: number) =>
  new Map(flashTargets(text, all(text), pattern, cursor).map(({ from, label }) => [from, label]));

describe('flashTargets', () => {
  test('finds nothing until something is typed', () => {
    const text = doc('abc');

    expect(flashTargets(text, all(text), '', 0)).toEqual([]);
  });

  test('labels the matches nearest the cursor first, by line and then column', () => {
    const text = doc('xa xa', 'xa', 'xa');
    const cursor = text.line(2).from + 1;
    const labels = labelAt(text, 'x', cursor);

    expect(labels.get(text.line(2).from)).toBe('s');
    expect([labels.get(0), labels.get(text.line(3).from)]).toEqual(['d', 'f']);
    expect(labels.get(3)).toBe('g');
  });

  test('never labels with a character that could come next after a match', () => {
    const text = doc('pa pd pf pS');
    const labels = [...labelAt(text, 'p', 0).values()];

    expect(labels).not.toContain('a');
    expect(labels).not.toContain('d');
    expect(labels).not.toContain('f');
    expect(labels).not.toContain('s');
    expect(labels).not.toContain('S');
    expect(labels).toEqual(['g', 'h', 'j', 'k']);
  });

  test('matches any case for a lowercase pattern, and only that case with a capital', () => {
    const text = doc('Foo foo FOO');

    expect([...labelAt(text, 'foo', 0).keys()]).toEqual([0, 4, 8]);
    expect([...labelAt(text, 'Foo', 0).keys()]).toEqual([0]);
  });

  test('a capital continuation still allows its lowercase label in a case-sensitive search', () => {
    const text = doc('xA xA');

    expect([...labelAt(text, 'xA', 0).values()]).toEqual(['a', 's']);
  });

  test('takes typed characters literally and finds overlapping matches', () => {
    const text = doc('a.b aaa');

    expect([...labelAt(text, '.', 0).keys()]).toEqual([1]);
    expect([...labelAt(text, 'aa', 4).keys()]).toEqual([4, 5]);
  });

  test('only searches what is visible', () => {
    const text = doc('one', 'two', 'one');

    expect(flashTargets(text, [{ from: 0, to: 7 }], 'one', 0).map(({ from }) => from)).toEqual([0]);
  });
});
