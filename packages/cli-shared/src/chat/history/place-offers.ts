import type { GitGraphRow, GitStatus } from '@visor/shared/git/git';
import { joinDrops, reorderCommit } from '@visor/shared/git/graph-drops';

type PlaceOptions = { rows: readonly GitGraphRow[]; status: GitStatus; id: string };

export const placeOffers = ({ rows, status, id }: PlaceOptions) => {
  const own = rows.filter((row) => row.own);
  const at = own.findIndex((row) => row.id === id);
  const newer = own[at - 1];
  const older = own[at + 1];

  if (at < 0) return [];

  const up = newer && reorderCommit(rows, status, id, newer.id, 'before');
  const down = older && reorderCommit(rows, status, id, older.id, 'after');

  return [
    ...(up ? [{ group: 'Reorder', label: `Move up past ${newer.short}`, action: up }] : []),
    ...(down ? [{ group: 'Reorder', label: `Move down past ${older.short}`, action: down }] : []),
    ...(older
      ? joinDrops(rows, status, id, older.id).map(({ label, action }) => ({
          group: `Join into ${older.short}`,
          label,
          action,
        }))
      : []),
  ];
};
