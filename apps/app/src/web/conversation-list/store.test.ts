import { beforeEach, describe, expect, it } from 'bun:test';

import { clearSelection, deselect, openIn, readSelection, selectIn, shownSelection } from './store';
import type { ListSelection } from './store';

const shown = (from: ListSelection, list: string, current: string) => {
  const keys = shownSelection(from, list, current);

  return keys === 'all' ? keys : [...keys];
};

beforeEach(clearSelection);

describe('shownSelection', () => {
  it('shows a pick only in the list that holds it', () => {
    const picked: ListSelection = { list: 'a', keys: new Set(['x', 'y']), opened: false };

    expect(shown(picked, 'a', '')).toEqual(['x', 'y']);
    expect(shown(picked, 'b', '')).toEqual([]);
  });

  it('shows an opened row only while it is still the open page', () => {
    const opened: ListSelection = { list: 'a', keys: new Set(['x']), opened: true };

    expect(shown(opened, 'a', 'x')).toEqual(['x']);
    expect(shown(opened, 'a', 'y')).toEqual([]);
  });

  it('keeps a Cmd-picked row that is not the open page', () => {
    expect(shown({ list: 'a', keys: new Set(['x']), opened: false }, 'a', 'y')).toEqual(['x']);
  });

  it('passes every row through, as after Cmd+A', () => {
    expect(shown({ list: 'a', keys: 'all', opened: false }, 'a', '')).toBe('all');
  });
});

describe('changes', () => {
  it('keeps the pick React Aria made for an opened row, with its anchor', () => {
    const pick = new Set(['x']);

    selectIn('a', pick);
    openIn('a', 'x');
    expect(readSelection()).toEqual({ list: 'a', keys: pick, opened: true });
    expect(readSelection().keys).toBe(pick);
  });

  it('leaves only the opened row after a tap, which toggles rather than replacing', () => {
    selectIn('a', new Set(['x', 'y']));
    openIn('a', 'y');
    expect(readSelection()).toEqual({ list: 'a', keys: new Set(['y']), opened: true });
  });

  it('moves the pick to the list it was made in', () => {
    selectIn('a', new Set(['x']));
    selectIn('b', new Set(['y']));
    expect(shown(readSelection(), 'a', '')).toEqual([]);
    expect(shown(readSelection(), 'b', '')).toEqual(['y']);
  });

  it('lets go of a removed row and keeps the rest', () => {
    selectIn('a', new Set(['x', 'y']));
    deselect('x');
    deselect('gone');
    expect(shown(readSelection(), 'a', '')).toEqual(['y']);
  });

  it('clears everything', () => {
    selectIn('a', new Set(['x']));
    clearSelection();
    expect(shown(readSelection(), 'a', '')).toEqual([]);
  });
});
