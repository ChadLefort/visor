import { moveWithin, stepPlacement } from '@visor/shared/order/order';
import type { Placement } from '@visor/shared/order/order';
import { matchesAction, useKeyLabel } from '@visor/ui/keys/keymap';
import { GripVertical } from 'lucide-react';
import type { KeyboardEvent, ReactElement, ReactNode } from 'react';
import {
  Button,
  DropIndicator,
  GridList,
  GridListItem,
  useDragAndDrop,
} from 'react-aria-components';
import type { GridListItemProps } from 'react-aria-components';

import './assets/reorder-list.css';

type ReorderRowProps = Omit<GridListItemProps, 'id' | 'textValue' | 'className' | 'children'> & {
  id: string;
  name: string;
  children: ReactNode;
};

export const ReorderRow = ({ id, name, children, ...row }: ReorderRowProps) => (
  <GridListItem {...row} id={id} data-row={id} textValue={name} className="reorder-row">
    <Button slot="drag" className="reorder-drag" aria-label={`Move ${name}`}>
      <GripVertical size={16} aria-hidden="true" />
    </Button>
    {children}
  </GridListItem>
);

type ReorderListProps<Row> = {
  label: string;
  rows: readonly Row[];
  disabled: boolean;
  onReorder: (keys: string[]) => void;
  children: (row: Row) => ReactElement;
};

export const ReorderList = <Row extends { id: string }>({
  label,
  rows,
  disabled,
  onReorder,
  children,
}: ReorderListProps<Row>) => {
  const order = rows.map(({ id }) => id);

  const move = (id: string, placement: Placement | undefined) => {
    const [moved] = (placement && moveWithin([order], id, placement)) ?? [];

    if (moved) onReorder(moved);
  };

  const { dragAndDropHooks } = useDragAndDrop<Row>({
    isDisabled: disabled,
    getItems: (keys) => [...keys].map((key) => ({ 'text/plain': String(key) })),
    getAllowedDropOperations: () => ['move'],
    onReorder: ({ keys, target }) => {
      const [key] = [...keys];

      if (keys.size !== 1 || key === undefined || target.dropPosition === 'on') return;

      move(String(key), { target: String(target.key), place: target.dropPosition });
    },
    renderDropIndicator: (target) => <DropIndicator className="reorder-drop" target={target} />,
  });

  // oxlint-disable-next-line visor/comments -- React Aria lists consume arrow keys to move focus
  // Capture, so the move keys reach the row before the list takes an arrow to move focus.
  const onKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>) => {
    const row = event.target instanceof Element ? event.target.closest('[data-row]') : null;
    const id = row?.getAttribute('data-row');

    if (!id || disabled) return;

    const up = matchesAction(event, 'list.move-up');

    if (!up && !matchesAction(event, 'list.move-down')) return;

    event.preventDefault();
    event.stopPropagation();
    move(id, stepPlacement([order], id, up ? -1 : 1));
  };

  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- It only hears the move keys on its rows, which keep their own roles.
    <div onKeyDownCapture={onKeyDownCapture}>
      <GridList
        aria-label={label}
        className="reorder-rows"
        items={rows}
        selectionMode="none"
        dragAndDropHooks={dragAndDropHooks}
        dependencies={[children, disabled]}
      >
        {children}
      </GridList>
    </div>
  );
};

export const ReorderKeys = () => {
  const up = useKeyLabel('list.move-up');
  const down = useKeyLabel('list.move-down');

  return (
    up &&
    down && (
      <span className="reorder-keys">
        Keyboard: focus a row, then {up} or {down} to move it.
      </span>
    )
  );
};
