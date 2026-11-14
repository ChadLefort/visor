import { typingTime } from '../motion/typed';

export type NeedsItem = {
  title: string;
  meta: string;
  source: 'Calendar' | 'GitHub' | 'Jira' | 'Agent';
  action: string;
  /** Where it lands once the list sorts by what can't wait: 0 first. */
  rank: number;
  /** When you act on it, and the action's past tense. Left alone, it stays. */
  done?: { at: number; label: string };
};

export const NEEDS_LOOP = 10;
const ARRIVE_AT = 0.4;
const ARRIVE_GAP = 0.35;
export const SORT_AT = 2.6;
/** The line over the panel once it has sorted, and a finished moment to hold on with reduced motion. */
export const ACT_LINE = 'Act on it right there, and it clears';
export const NEEDS_REST = SORT_AT + typingTime(ACT_LINE) + 0.3;
/** How long an acted-on row shows its new label before it leaves. */
const CLEAR_AFTER = 0.9;

export const NEEDS_ITEMS: NeedsItem[] = [
  {
    title: 'Team standup',
    meta: 'in 5 min · Calendar',
    source: 'Calendar',
    action: 'Join',
    rank: 1,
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
    title: 'Move TEST-431 to QA',
    meta: 'Jira · reviewed and merged',
    source: 'Jira',
    action: 'Move',
    rank: 4,
    done: { at: 5.9, label: 'Moved' },
  },
  {
    title: 'Should the banner be dismissible?',
    meta: 'TEST-431 is waiting on your answer',
    source: 'Agent',
    action: 'Reply',
    rank: 0,
    done: { at: 4.1, label: 'Replied' },
  },
];

/** The rows showing at second `t`, in display order, each with its label and whether it's done. */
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
