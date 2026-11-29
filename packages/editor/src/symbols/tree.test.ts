import { describe, expect, it } from 'bun:test';

import { filterSymbols, firstMatch, matchIn, parentIds, sameTrail, symbolTrail } from './tree';
import type { SymbolNode } from './tree';

const symbol = (name: string, from: number, to: number, children: SymbolNode[] = []) => ({
  id: name,
  name,
  kind: 12,
  line: 1,
  column: 1,
  from,
  to,
  children,
});

const grow = symbol('grow', 12, 18);
const box = symbol('Box', 10, 20, [symbol('size', 11, 11), grow]);
const outer = symbol('outer', 30, 40);
const symbols = [box, outer];

describe('symbolTrail', () => {
  it('names what a position is inside, outermost first', () => {
    expect(symbolTrail(symbols, 15).map(({ name }) => name)).toEqual(['Box', 'grow']);
    expect(symbolTrail(symbols, 10).map(({ name }) => name)).toEqual(['Box']);
    expect(symbolTrail(symbols, 25)).toEqual([]);
  });

  it('tells a move inside the same symbols from one out of them', () => {
    expect(sameTrail(symbolTrail(symbols, 13), symbolTrail(symbols, 17))).toBe(true);
    expect(sameTrail(symbolTrail(symbols, 13), symbolTrail(symbols, 19))).toBe(false);
  });
});

describe('filterSymbols', () => {
  it('keeps a match with what it’s inside, and drops the rest', () => {
    const [found, ...others] = filterSymbols(symbols, ' GRO ');

    expect(others).toEqual([]);
    expect(found?.name).toBe('Box');
    expect(found?.children.map(({ name }) => name)).toEqual(['grow']);
  });

  it('shows everything for an empty query and nothing for one with no match', () => {
    expect(filterSymbols(symbols, '  ').map(({ name }) => name)).toEqual(['Box', 'outer']);
    expect(filterSymbols(symbols, 'nope')).toEqual([]);
  });
});

it('finds the first symbol whose own name matches, not what it’s inside', () => {
  expect(firstMatch(symbols, 'gro')?.name).toBe('grow');
  expect(firstMatch(symbols, 'o')?.name).toBe('Box');
  expect(firstMatch(symbols, 'nope')).toBeUndefined();
});

it('lists only what has others inside it as able to open and close', () => {
  expect(parentIds(symbols)).toEqual(['Box']);
});

it('says where a query shows in a name', () => {
  expect(matchIn('fetchUser', 'USER')).toEqual({ start: 5, end: 9 });
  expect(matchIn('fetchUser', 'nope')).toBeUndefined();
  expect(matchIn('fetchUser', ' ')).toBeUndefined();
});
