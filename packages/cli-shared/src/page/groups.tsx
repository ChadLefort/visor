import type { PageRow } from './rows';
import { Says } from './Says';
import type { SaysProps } from './Says';
import { SectionHeading } from './SectionHeading';
import type { HeadingLook } from './SectionHeading';

export type RowGroup = HeadingLook & {
  id: string;
  says?: SaysProps;
  rows: readonly PageRow[];
};

const underHeading = (rows: readonly PageRow[]): PageRow[] =>
  rows.map((row, index) => ({ ...row, under: true, ...(index === 0 && { gap: 1 }) }));

export const groupRows = (groups: readonly RowGroup[]): PageRow[] =>
  groups.flatMap(({ id, says, rows, ...look }) => [
    { id: `group ${id}`, gap: 2, start: <SectionHeading {...look} /> },
    ...underHeading([...(says ? [{ id: `says ${id}`, start: <Says {...says} /> }] : []), ...rows]),
  ]);
