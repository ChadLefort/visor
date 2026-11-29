import { persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import type { RefObject } from 'react';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { sizeOf } from '~/web/shared/element-size';

const AgendaShapeSchema = z.object({ rows: z.array(z.number().check(z.nonnegative())) });

const agendaShape = persistedStore<z.infer<typeof AgendaShapeSchema>>({
  key: 'visor:calendar:agenda',
  defaults: { rows: [0, 0, 0] },
  schema: z.partial(AgendaShapeSchema),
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
