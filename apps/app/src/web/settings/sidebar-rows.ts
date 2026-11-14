import { DIVIDER, type RailEntry } from '@visor/shared/views';

/** A row on Settings, Sidebar: a view, or one of the dividers, which are told apart by place. */
export type RailRow = { key: string; entry: RailEntry };

export const railRows = (order: readonly RailEntry[]): RailRow[] => {
  let dividers = 0;

  return order.map((entry) => ({
    key: entry === DIVIDER ? `${DIVIDER}-${dividers++}` : entry,
    entry,
  }));
};

/** The order with one row moved before or after another, as a drop puts it. */
export const moveRow = (
  rows: readonly RailRow[],
  key: string,
  target: string,
  position: 'before' | 'after',
) => {
  const moving = rows.find((row) => row.key === key);
  const rest = rows.filter((row) => row.key !== key);
  const at = rest.findIndex((row) => row.key === target);

  if (!moving || at < 0) return rows.map(({ entry }) => entry);

  const place = position === 'after' ? at + 1 : at;

  return [...rest.slice(0, place), moving, ...rest.slice(place)].map(({ entry }) => entry);
};

/** The order with one row a step up or down, as Alt+Up and Alt+Down move it. */
export const shiftRow = (rows: readonly RailRow[], key: string, step: -1 | 1) => {
  const at = rows.findIndex((row) => row.key === key);
  const neighbor = rows[at + step];

  if (at < 0 || !neighbor) return rows.map(({ entry }) => entry);

  return moveRow(rows, key, neighbor.key, step > 0 ? 'after' : 'before');
};
