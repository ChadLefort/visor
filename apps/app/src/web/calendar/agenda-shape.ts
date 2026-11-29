import { hasFields, persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import type { RefObject } from 'react';
import { useStore } from 'zustand';

import { isHeights, sizeOf } from '~/web/shared/element-size';

type AgendaShape = { rows: number[] };

const agendaShape = persistedStore<AgendaShape>({
  key: 'visor:calendar:agenda',
  defaults: { rows: [0, 0, 0] },
  accept: (value): value is AgendaShape => hasFields<AgendaShape>(value, { rows: isHeights }),
});

const MOST_ROWS = 10;

export const useAgendaBones = () =>
  useStore(agendaShape, (state) => state.rows).slice(0, MOST_ROWS);

export const useRememberAgenda = (list: RefObject<HTMLElement | null>, events: string) => {
  useEffect(() => {
    const element = list.current;

    const keep = () => {
      const rows = [...(element?.querySelectorAll(':scope > li') ?? [])].map((row) => sizeOf(row));

      if (JSON.stringify(rows) !== JSON.stringify(agendaShape.getState().rows)) {
        agendaShape.setState({ rows });
      }
    };

    const observer = new ResizeObserver(keep);

    for (const row of element?.querySelectorAll(':scope > li') ?? []) observer.observe(row);

    keep();

    return () => observer.disconnect();
  }, [list, events]);
};
