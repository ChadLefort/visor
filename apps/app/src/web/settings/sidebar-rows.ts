import { DIVIDER } from '@visor/shared/navigation/views';
import type { RailEntry } from '@visor/shared/navigation/views';

export type RailRow = { id: string; entry: RailEntry };

export const railRows = (order: readonly RailEntry[]): RailRow[] => {
  let dividers = 0;

  return order.map((entry) => ({
    id: entry === DIVIDER ? `${DIVIDER}-${dividers++}` : entry,
    entry,
  }));
};
