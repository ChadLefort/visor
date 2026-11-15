import { hasFields, persistedStore } from '@visor/ui/state/persisted';
import { type RefObject, useEffect } from 'react';
import { useStore } from 'zustand';

import { sizeOf } from '@/web/shared/remembered-heights';

/** The first day's events as they last showed, by height in CSS pixels; 0 unmeasured. */
type AgendaShape = { rows: number[] };

const isHeights = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.every((height) => typeof height === 'number' && Number.isFinite(height) && height >= 0);

// Before the calendar has shown here: a few events, at the usual one line under each title.
const agendaShape = persistedStore<AgendaShape>({
  key: 'visor:calendar:agenda',
  defaults: { rows: [0, 0, 0] },
  accept: (value): value is AgendaShape => hasFields<AgendaShape>(value, { rows: isHeights }),
});

// Past these, the bones already run off the screen.
const MOST_ROWS = 10;

/** The day list's event bones while the events load, each as tall as last time's, if known. */
export const useAgendaBones = () =>
  useStore(agendaShape, (state) => state.rows).slice(0, MOST_ROWS);

/**
 * Keeps the first day's events' heights from `list`, left empty on a day with none, once loaded, and again whenever one lands,
 * leaves or changes height, so the next visit's bones are as many and as tall.
 */
export const useRememberAgenda = (list: RefObject<HTMLElement | null>, events: string) => {
  useEffect(() => {
    const element = list.current;

    const keep = () => {
      // A day with nothing scheduled has no list, and its next bones none.
      const rows = [...(element?.querySelectorAll(':scope > li') ?? [])].map((row) => sizeOf(row));

      if (JSON.stringify(rows) !== JSON.stringify(agendaShape.getState().rows))
        agendaShape.setState({ rows });
    };

    const observer = new ResizeObserver(keep);

    for (const row of element?.querySelectorAll(':scope > li') ?? []) observer.observe(row);

    keep();

    return () => observer.disconnect();
  }, [list, events]);
};
