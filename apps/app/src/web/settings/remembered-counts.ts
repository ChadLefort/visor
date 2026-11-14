import { isRecordOf, latest, persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import { useStore } from 'zustand';

type Counts = { counts: Record<string, number> };

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

// How many rows each of Settings' lists had when it last loaded, by list.
const remembered = persistedStore<Counts>({
  key: 'visor:settings:counts',
  defaults: { counts: {} },
  accept: (value): value is Counts =>
    typeof value === 'object' &&
    value !== null &&
    'counts' in value &&
    isRecordOf(value.counts, isCount),
});

/**
 * How many rows `list` had last time, so its bones are as many as the rows that replace them, or
 * `usual` before it has ever loaded here.
 */
export const useRememberedCount = (list: string, usual: number) =>
  useStore(remembered, (state) => state.counts[list] ?? usual);

/** Keeps how many rows each list has once they've loaded, by list, for their bones next time. */
export const useRememberCounts = (counts: Readonly<Record<string, number>> | undefined) => {
  useEffect(() => {
    const { counts: kept } = latest(remembered);

    if (!counts || Object.entries(counts).every(([list, count]) => kept[list] === count)) return;

    remembered.setState({ counts: { ...kept, ...counts } });
  }, [counts]);
};
