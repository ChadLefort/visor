import { type FC, type MouseEvent, type ReactNode, use, useId } from 'react';
import { GridList, type Key } from 'react-aria-components';

import { BulkMenu } from './bulk';
import { ListContext, OpenRowContext } from './row';
import { clearSelection, selectIn, useListSelection } from './store';
import './assets/conversation-list.css';

const keyOf = (row: Element | null) => (row instanceof HTMLElement ? row.dataset.key : undefined);

// React Aria marks each row it has selected, all of them after Cmd+A too.
const selectedRows = (list: Element) =>
  [...list.querySelectorAll('[role="row"][aria-selected="true"]')].flatMap(
    (row) => keyOf(row) ?? [],
  );

type ConversationListProps = {
  'aria-label': string;
  /** The open page's row, which shows apart from the rows picked. */
  selected: string;
  id?: string;
  className?: string;
  hidden?: boolean;
  /** Rows that open but can't be picked, like another instance's or a pinned project. */
  unselectable?: Iterable<Key>;
  renderEmptyState?: () => ReactNode;
  children: ReactNode;
};

/**
 * Chats and tickets as React Aria's grid list: a click opens one, Cmd or Ctrl-click, Shift-click
 * and Shift with the arrows pick several, Esc lets them go, and right-clicking them acts on them all.
 * A pick stays within one list, and picking in another lets it go.
 */
export const ConversationList: FC<ConversationListProps> = ({
  selected,
  unselectable,
  renderEmptyState,
  children,
  ...props
}) => {
  const list = useId();
  const { keys, opened } = useListSelection(list, selected);
  const bulk = use(BulkMenu);

  /**
   * Right-clicking a selected row acts on the whole selection. Right-clicking any other row lets
   * the selection go first, as Finder does, so its own menu never seems to act on rows still
   * marked. This runs before the row's own handler, and the menu that opens first wins.
   */
  const onContextMenuCapture = (event: MouseEvent<HTMLElement>) => {
    const key = keyOf(
      event.target instanceof Element ? event.target.closest('[role="row"]') : null,
    );

    if (!key) return;

    const picked = selectedRows(event.currentTarget);

    if (!picked.includes(key)) {
      clearSelection();

      return;
    }

    bulk?.open({ event, keys: picked, current: selected });
  };

  return (
    <ListContext value={list}>
      <OpenRowContext value={selected}>
        <GridList
          {...props}
          className={`conversation-list ${props.className ?? ''}`}
          data-opened={opened || undefined}
          selectionMode="multiple"
          selectionBehavior="replace"
          selectedKeys={keys}
          onSelectionChange={(next) => selectIn(list, next)}
          disabledKeys={unselectable}
          disabledBehavior="selection"
          // Esc goes on to close a sheet unless there are picked rows to let go of.
          escapeKeyBehavior={opened ? 'none' : 'clearSelection'}
          // Letters are keys elsewhere, Vim's motions among them, rather than a jump to a title.
          disallowTypeAhead
          renderEmptyState={renderEmptyState}
          onContextMenuCapture={onContextMenuCapture}
        >
          {children}
        </GridList>
      </OpenRowContext>
    </ListContext>
  );
};
