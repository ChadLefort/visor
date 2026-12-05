import { afterEach, beforeEach, expect, test, vi } from 'bun:test';

import { agentPaneActivity, createAgentPanes } from './agent-panes';
import type { RexPaneInfo } from './bridge';

const PANE = 'block:00000000-0000-4000-8000-000000000002';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const KEY = `rex:session:00000000-0000-4000-8000-000000000001:${PANE}`;
const SINCE = Date.parse('2026-12-05T12:00:00.000Z');

const info = (patch: Partial<RexPaneInfo> = {}): RexPaneInfo => ({
  title: 'Fframes promo videos',
  program: 'claude',
  cwd: '/Users/owner/development/fframes',
  status: 'working',
  ...patch,
});

test('says what an agent in a pane is doing, and where, as its Live Activity row', () => {
  expect(agentPaneActivity(KEY, info(), SINCE)).toEqual({
    key: KEY,
    title: 'Fframes promo videos',
    stage: 'Working',
    status: 'running',
    detail: 'Claude Code in fframes',
    since: '2026-12-05T12:00:00.000Z',
  });
  expect(
    agentPaneActivity(KEY, info({ status: 'blocked', title: '', cwd: undefined }), SINCE),
  ).toMatchObject({
    title: 'Claude Code',
    stage: 'Needs you',
    status: 'blocked',
    detail: 'Claude Code',
  });
});

test('shows only an agent that works or waits, and masks what looks like a secret', () => {
  expect(agentPaneActivity(KEY, info({ program: 'bun' }), SINCE)).toBeUndefined();
  expect(agentPaneActivity(KEY, info({ status: 'done' }), SINCE)).toBeUndefined();
  expect(agentPaneActivity(KEY, info({ status: 'idle' }), SINCE)).toBeUndefined();
  expect(
    agentPaneActivity(KEY, info({ title: 'Rotate ghp_0123456789abcdefghijABCDEFGHIJ' }), SINCE)
      ?.title,
  ).toBe('Rotate [REDACTED]');
});

test('lists nothing until Rex was first read, then keeps a pane whose agent stopped for half a minute', () => {
  const panes = createAgentPanes();
  const row = agentPaneActivity(KEY, info(), SINCE);

  if (!row) throw new Error('No row');

  panes.saw(PANE, row);
  expect(panes.list()).toBeUndefined();

  panes.seeded();
  panes.saw(PANE, undefined);
  vi.advanceTimersByTime(20_000);
  expect(panes.list()).toEqual([row]);

  panes.saw(PANE, row);
  vi.advanceTimersByTime(60_000);
  expect(panes.list()).toEqual([row]);
  expect(panes.since(PANE)).toBe(SINCE);

  panes.saw(PANE, undefined);
  vi.advanceTimersByTime(29_000);
  expect(panes.list()).toEqual([row]);
  vi.advanceTimersByTime(1000);
  expect(panes.list()).toEqual([]);
});

test('holds every pane for half a minute when Rex goes away, so one Rex lists again keeps its row', () => {
  const panes = createAgentPanes();
  const row = agentPaneActivity(KEY, info(), SINCE);
  const other = agentPaneActivity(`${KEY}0`, info(), SINCE);

  if (!row || !other) throw new Error('No row');

  panes.seeded();
  panes.saw(PANE, row);
  panes.saw(`${PANE}0`, other);
  panes.lost();
  vi.advanceTimersByTime(10_000);
  expect(panes.list()).toEqual([row, other]);

  panes.saw(PANE, row);
  vi.advanceTimersByTime(20_000);
  expect(panes.list()).toEqual([row]);
});
