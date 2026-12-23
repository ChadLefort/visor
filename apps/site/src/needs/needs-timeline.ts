import { typingTime } from '../motion/typed';

export type NeedKind =
  'question' | 'publish' | 'failing' | 'conflicts' | 'review' | 'merge' | 'disk';

export type NeedsItem = {
  kind: NeedKind;
  title: string;
  meta: string;
  action: string;
  rank: number;
  done?: { at: number; label: string };
};

export const NEEDS_LOOP = 12;
const ARRIVE_AT = 0.3;
const ARRIVE_GAP = 0.28;
export const SORT_AT = 2.8;
export const ACT_LINE = 'Act on it right there, and it clears';
export const NEEDS_REST = SORT_AT + typingTime(ACT_LINE) + 0.3;
const CLEAR_AFTER = 0.95;
const WIPE = 0.65;
const APPEAR = 0.4;
const MOVE = 0.4;

export const NEEDS_ITEMS: NeedsItem[] = [
  {
    kind: 'disk',
    title: 'mac-mini is low on disk',
    meta: '4% left',
    action: 'Open',
    rank: 6,
  },
  {
    kind: 'merge',
    title: 'Merge test-chambers#135',
    meta: 'Approved, checks passed',
    action: 'Merge',
    rank: 5,
    done: { at: 9.2, label: 'Merged' },
  },
  {
    kind: 'failing',
    title: 'Checks fail on test-chambers#140',
    meta: '2 of 9 failed',
    action: 'Fix',
    rank: 2,
    done: { at: 7.8, label: 'Fixing' },
  },
  {
    kind: 'question',
    title: 'Should the banner be dismissible?',
    meta: 'An agent is waiting on your answer',
    action: 'Reply',
    rank: 0,
    done: { at: 5, label: 'Replied' },
  },
  {
    kind: 'review',
    title: 'Review test-chambers#138',
    meta: 'Your review is requested',
    action: 'Review',
    rank: 4,
  },
  {
    kind: 'conflicts',
    title: 'Conflicts on test-chambers#121',
    meta: '2 files conflict with main',
    action: 'Resolve',
    rank: 3,
  },
  {
    kind: 'publish',
    title: 'Publish the login fix',
    meta: 'The review stage is done',
    action: 'Start',
    rank: 1,
    done: { at: 6.4, label: 'Started' },
  },
];

export const needsRows = (t: number) => {
  const sorted = t >= SORT_AT;

  return NEEDS_ITEMS.map((item, arrival) => ({ item, arrival }))
    .filter(
      ({ item, arrival }) =>
        t >= ARRIVE_AT + arrival * ARRIVE_GAP && !(item.done && t >= item.done.at + CLEAR_AFTER),
    )
    .sort((a, b) => (sorted ? a.item.rank - b.item.rank : a.arrival - b.arrival))
    .map(({ item }) => ({ item, acted: Boolean(item.done && t >= item.done.at) }));
};

export const pointerAt = (t: number) => {
  if (t < SORT_AT) return undefined;

  const next = needsRows(t).findIndex(({ item }) => item.done);

  return next < 0 ? undefined : next;
};

const share = (since: number, time: number) => Math.min(1, Math.max(0, since / time));

const MOVES = [
  SORT_AT,
  ...NEEDS_ITEMS.flatMap(({ done }) => (done ? [done.at + CLEAR_AFTER] : [])),
].toSorted((a, b) => a - b);

const indexAt = (item: NeedsItem, t: number) => needsRows(t).findIndex((row) => row.item === item);

export const placeAt = (item: NeedsItem, t: number) => {
  const to = indexAt(item, t);
  const moved = MOVES.findLast((at) => t >= at);

  if (moved === undefined) return to;

  const from = indexAt(item, moved - 0.001);
  const eased = 1 - (1 - share(t - moved, MOVE)) ** 3;

  return from + (to - from) * eased;
};

export const wipeAt = (item: NeedsItem, t: number) => ({
  shown: share(t - ARRIVE_AT - NEEDS_ITEMS.indexOf(item) * ARRIVE_GAP, APPEAR),
  gone: item.done ? share(t - item.done.at - (CLEAR_AFTER - WIPE), WIPE) : 0,
});
