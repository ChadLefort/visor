import { expect, test } from 'bun:test';

import type { PaneSide } from '../panes/pane-tree';
import { rexPaneKey, rexPaneOf } from './rex';
import type { RexWindow } from './rex';
import {
  REX_STATUS_LABELS,
  rexEntry,
  rexFrames,
  rexNeighbor,
  rexPaneCount,
  rexPrograms,
  rexWindowName,
  rexWindowStatus,
} from './rex-layout';
import fixtures from './rex-layout.fixtures.json';

const SESSION = 'session:00000000-0000-4000-8000-000000000001';

const [x = 0, y = 0, width = 0, height = 0] = fixtures.room;

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- JSON can't say its statuses and splits are Rex's
const windowOf = (window: unknown) => window as RexWindow;

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fixture's sides are these four words
const sideOf = (side: string) => side as PaneSide;

for (const { about, window, ...expected } of fixtures.cases) {
  test(about, () => {
    const shown = windowOf(window);

    const frames = Object.entries(rexFrames(shown, { x, y, width, height }, fixtures.gap)).map(
      ([id, frame]) => [id, [frame.x, frame.y, frame.width, frame.height]],
    );

    expect(Object.fromEntries(frames)).toEqual(expected.frames);
    expect(rexWindowName(shown, expected.number)).toBe(expected.name);
    expect(rexPaneCount(shown)).toBe(expected.count);
    expect(rexPrograms(shown)).toEqual(expected.programs);
    expect<string>(rexWindowStatus(shown)).toBe(expected.status);

    for (const { recent, side, to } of expected.moves) {
      expect(rexNeighbor(shown, sideOf(side), recent) ?? null).toBe(to);
    }

    for (const { recent, edge, to } of expected.entries) {
      expect(rexEntry(shown, sideOf(edge), recent) ?? null).toBe(to);
    }
  });
}

test('says a status in words', () => {
  expect(REX_STATUS_LABELS).toEqual(fixtures.labels);
});

test('reads a pane key back, and nothing else', () => {
  const block = 'block:00000000-0000-4000-8000-00000000000a';

  expect(rexPaneOf(rexPaneKey(SESSION, block))).toEqual({ session: SESSION, block });
  expect(rexPaneOf('pane-0123456789abcdef')).toBeUndefined();
});
