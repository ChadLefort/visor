/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it } from 'bun:test';

import { renderHook } from '@testing-library/react';

import { clearSelection, deselect, openIn, selectIn, useListSelection } from './store';

const selection = (list: string, current: string) =>
  renderHook(() => useListSelection(list, current)).result.current;

const shown = (list: string, current: string) => {
  const { keys } = selection(list, current);

  return keys === 'all' ? keys : [...keys];
};

beforeEach(clearSelection);

describe('what a list shows', () => {
  it('shows a pick only in the list that holds it', () => {
    selectIn('a', new Set(['x', 'y']));

    expect(shown('a', '')).toEqual(['x', 'y']);
    expect(shown('b', '')).toEqual([]);
  });

  it('shows an opened row only while it is still the open page', () => {
    openIn('a', 'x');

    expect(shown('a', 'x')).toEqual(['x']);
    expect(shown('a', 'y')).toEqual([]);
  });

  it('keeps a Cmd-picked row that is not the open page', () => {
    selectIn('a', new Set(['x']));

    expect(shown('a', 'y')).toEqual(['x']);
  });

  it('passes every row through, as after Cmd+A', () => {
    selectIn('a', 'all');

    expect(shown('a', '')).toBe('all');
  });
});

describe('changes', () => {
  it('keeps the pick React Aria made for an opened row, with its anchor', () => {
    const pick = new Set(['x']);

    selectIn('a', pick);
    openIn('a', 'x');
    expect(selection('a', 'x').keys).toBe(pick);
    expect(selection('a', 'x').opened).toBe(true);
  });

  it('leaves only the opened row after a tap, which toggles rather than replacing', () => {
    selectIn('a', new Set(['x', 'y']));
    openIn('a', 'y');
    expect(shown('a', 'y')).toEqual(['y']);
    expect(selection('a', 'y').opened).toBe(true);
  });

  it('moves the pick to the list it was made in', () => {
    selectIn('a', new Set(['x']));
    selectIn('b', new Set(['y']));
    expect(shown('a', '')).toEqual([]);
    expect(shown('b', '')).toEqual(['y']);
  });

  it('lets go of a removed row and keeps the rest', () => {
    selectIn('a', new Set(['x', 'y']));
    deselect('x');
    deselect('gone');
    expect(shown('a', '')).toEqual(['y']);
  });

  it('clears everything', () => {
    selectIn('a', new Set(['x']));
    clearSelection();
    expect(shown('a', '')).toEqual([]);
  });
});
