import { expect, test } from 'bun:test';

import cases from './run-fold.fixtures.json';
import { runsUnder, runsUnfolded } from './run-rows';

test.each(cases.folds)('$name', ({ items, shown, folded }) => {
  const listed = items.map((item) => ({
    key: item.key,
    ...('runOf' in item && item.runOf ? { runOf: { key: item.runOf } } : {}),
    ...('archived' in item ? { archivedAt: '2026-11-12T10:00:00.000Z' } : {}),
  }));

  const rows = listed.filter((item) => shown.includes(item.key) && !('archivedAt' in item));

  expect([...runsUnder(listed, new Set(rows.map(({ key }) => key)))]).toEqual(folded);
});

test.each(cases.unfolds)('$name', ({ chosen, waiting, runs, open, unfolded }) => {
  const rows = runs.map((key) => ({ key }));

  expect(runsUnfolded({ chosen, waiting, runs: rows, open })).toBe(unfolded);
});
