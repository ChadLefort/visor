import type { PageRow } from './rows';
import { Says } from './Says';
import type { SaysProps } from './Says';
import { SectionHeading } from './SectionHeading';

export type RowGroup = {
  id: string;
  label: string;
  note?: string;
  says?: SaysProps;
  rows: readonly PageRow[];
};

export const groupRows = (groups: readonly RowGroup[]): PageRow[] =>
  groups.flatMap(({ id, label, note, says, rows }, index) => [
    {
      id: `group ${id}`,
      spaced: index > 0,
      start: <SectionHeading label={label} note={note} />,
    },
    ...(says ? [{ id: `says ${id}`, start: <Says {...says} /> }] : []),
    ...rows,
  ]);
