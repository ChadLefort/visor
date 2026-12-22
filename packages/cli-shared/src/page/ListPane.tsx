import { TextAttributes } from '@opentui/core';
import { Line } from '@visor/cli-shared/components/Line';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

import { usePagePane } from './page-pane';
import { RowList } from './RowList';
import type { PageRow } from './rows';
import { Says } from './Says';
import { useLitId, usePageStore } from './store';

export type ListItem = {
  id: string;
  mark: ReactNode;
  title: string;
  about?: string;
  note?: string;
};

export type ListGroup<Item extends ListItem = ListItem> = {
  id: string;
  label: string;
  items: readonly Item[];
  says?: { text: string; failed?: boolean };
};

export const useChosen = <Item extends ListItem>(
  name: string,
  groups: readonly ListGroup<Item>[],
) => {
  const items = groups.flatMap((group) => group.items);

  const lit = useLitId(
    name,
    items.map(({ id }) => id),
  );

  return items.find(({ id }) => id === lit);
};

const Heading = ({ label, count }: { label: string; count: number }) => {
  const hex = useHex();

  return (
    <text fg={hex.muted} wrapMode="none">
      <strong>{label}</strong>
      {count > 0 && `  ${count}`}
    </text>
  );
};

type ItemLineProps = { item: ListItem; chosen: boolean };

const ItemLine = ({ item: { mark, title, about }, chosen }: ItemLineProps) => {
  const hex = useHex();

  return (
    <Line
      fg={chosen ? hex.primary : hex.text}
      attributes={chosen ? TextAttributes.BOLD : TextAttributes.NONE}
    >
      {mark}
      {'  '}
      {title}
      {about && <span fg={hex.muted}>{`  ${about}`}</span>}
    </Line>
  );
};

type ListPaneProps = {
  name: string;
  above?: PageRow;
  groups: readonly ListGroup[];
  moves?: readonly PaneMove[];
};

export const ListPane = ({ name, above, groups, moves }: ListPaneProps) => {
  const { pick, focus } = usePageStore().getState();
  const { beside } = usePagePane();
  const chosen = useChosen(name, groups);

  const rowsOf = ({ id: group, label, items, says }: ListGroup, index: number): PageRow[] => [
    {
      id: `group ${group}`,
      spaced: index > 0 || above !== undefined,
      start: <Heading label={label} count={items.length} />,
    },
    ...(says ? [{ id: `says ${group}`, start: <Says {...says} /> }] : []),
    ...items.map((item) => {
      const read = () => {
        pick(name, item.id);
        focus('item');
      };

      return {
        id: item.id,
        start: <ItemLine item={item} chosen={item === chosen} />,
        end: item.note === undefined ? undefined : <Says text={item.note} />,
        run: read,
        press: beside ? () => {} : read,
      };
    }),
  ];

  return (
    <RowList
      name={name}
      rows={[...(above ? [above] : []), ...groups.flatMap(rowsOf)]}
      enter="Read"
      extra={moves}
    />
  );
};
