import { typingTime } from '../motion/typed';

export type NeedsItem = {
  title: string;
  meta: string;
  source: 'Agent' | 'GitHub' | 'Server';
  action: string;
  rank: number;
  done?: { at: number; label: string };
};

export const NEEDS_LOOP = 10;
const ARRIVE_AT = 0.4;
const ARRIVE_GAP = 0.35;
export const SORT_AT = 2.6;
export const ACT_LINE = 'Act on it right there, and it clears';
export const NEEDS_REST = SORT_AT + typingTime(ACT_LINE) + 0.3;
const CLEAR_AFTER = 0.9;

export const NEEDS_ITEMS: NeedsItem[] = [
  {
    title: 'mac-mini is low on disk',
    meta: '4% left',
    source: 'Server',
    action: 'Open',
    rank: 4,
  },
  {
    title: 'Merge test-chambers#135',
    meta: 'approved · checks passed',
    source: 'GitHub',
    action: 'Merge',
    rank: 3,
    done: { at: 5.0, label: 'Merged' },
  },
  {
    title: 'Fix conflicts on test-chambers#121',
    meta: '2 files conflict with main',
    source: 'GitHub',
    action: 'Resolve',
    rank: 2,
  },
  {
    title: 'Publish the login fix',
    meta: 'review completed',
    source: 'Agent',
    action: 'Start',
    rank: 1,
    done: { at: 5.9, label: 'Started' },
  },
  {
    title: 'Should the banner be dismissible?',
    meta: 'an agent is waiting on your answer',
    source: 'Agent',
    action: 'Reply',
    rank: 0,
    done: { at: 4.1, label: 'Replied' },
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
