import { TextAttributes } from '@opentui/core';
import { Line } from '@visor/cli-shared/components/Line';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

import { groupRows } from './groups';
import type { RowGroup } from './groups';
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

export type ListGroup<Item extends ListItem = ListItem> = Omit<RowGroup, 'rows' | 'note'> & {
  items: readonly Item[];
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

  const itemRow = (item: ListItem): PageRow => {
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
  };

  const rows = groupRows(
    groups.map(({ items, ...group }) => ({
      ...group,
      note: items.length ? String(items.length) : undefined,
      rows: items.map(itemRow),
    })),
  );

  return <RowList name={name} rows={above ? [above, ...rows] : rows} enter="Read" extra={moves} />;
};
