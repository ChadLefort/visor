import { latest, persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

const CountsSchema = z.object({ counts: z.record(z.string(), z.int().check(z.nonnegative())) });

const remembered = persistedStore<z.infer<typeof CountsSchema>>({
  key: 'visor:settings:counts',
  defaults: { counts: {} },
  schema: CountsSchema,
});

export const useRememberedCount = (list: string, usual: number) =>
  useStore(remembered, (state) => state.counts[list] ?? usual);

export const useRememberCounts = (counts: Readonly<Record<string, number>> | undefined) => {
  useEffect(() => {
    const { counts: kept } = latest(remembered);

    if (!counts || Object.entries(counts).every(([list, count]) => kept[list] === count)) return;

    remembered.setState({ counts: { ...kept, ...counts } });
  }, [counts]);
};
