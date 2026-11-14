import type { Ticket } from '@visor/shared/types';
import { type ContextMenuSections, useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import type { CSSProperties, FC, ReactNode } from 'react';
import { GridListItem } from 'react-aria-components';

import { currentRow, useRowPress } from '@/web/conversation-list/row';

import { ConversationRowDialogs } from './ConversationRowDialogs';
import { useConversationRowActions } from './useConversationRowActions';

type ConversationRowProps = {
  ticket: Ticket;
  selected: boolean;
  onSelect: (key: string) => void;
  textValue: string;
  className?: string;
  style?: CSSProperties;
  /** Marks a row that shows a status line, which compact cards keep room for. */
  details?: boolean;
  menu: (actions: ReturnType<typeof useConversationRowActions>) => ContextMenuSections;
  /** Shown above the row's own lines, like a search result's project. */
  lead?: ReactNode;
  /** A control at the row's end, like Snoozed's Unsnooze. */
  trailing?: ReactNode;
  /** A line under the row's own, like why what it opens didn't open. */
  notice?: ReactNode;
  children: ReactNode;
};

/** A ticket or chat in a sidebar list, with the press, menu and dialogs every such row shares. */
export const ConversationRow: FC<ConversationRowProps> = ({
  ticket,
  selected,
  onSelect,
  textValue,
  className,
  style,
  details,
  menu,
  lead,
  trailing,
  notice,
  children,
}) => {
  const actions = useConversationRowActions(ticket, selected);
  const openMenu = useContextMenu();
  const press = useRowPress(ticket.key, onSelect);

  return (
    <GridListItem
      id={ticket.key}
      textValue={textValue}
      ref={currentRow(selected)}
      className={['ticket-item', className, selected && 'selected'].filter(Boolean).join(' ')}
      style={style}
      data-details={details || undefined}
      {...{ [VIM.item]: true }}
      data-context-menu
      data-trailing={trailing ? true : undefined}
      {...actions.prefetch}
      onPress={press}
      onContextMenu={(event) => {
        // A dialog the row renders sits in a portal, and its right-clicks still bubble here.
        if (event.currentTarget.contains(event.target as Node)) openMenu?.(event, menu(actions));
      }}
    >
      {lead}
      {children}
      {trailing}
      {notice}
      <ConversationRowDialogs ticket={ticket} actions={actions} />
    </GridListItem>
  );
};
