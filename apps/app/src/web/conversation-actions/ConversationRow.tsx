import type { Ticket } from '@visor/shared/chats/ticket';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import type { CSSProperties, FC, ReactNode } from 'react';
import { GridListItem } from 'react-aria-components';

import { currentRow, useRowPress } from '~/web/conversation-list/row';
import { RunRows, RunsPill } from '~/web/orchestration/RunFold';
import { useRunFold } from '~/web/orchestration/useRunFold';
import { useRowDrag } from '~/web/sections/row-drag';

import { ConversationRowDialogs } from './ConversationRowDialogs';
import { useConversationRowActions } from './useConversationRowActions';

type ConversationRowProps = {
  ticket: Ticket;
  selected: boolean;
  onSelect: (key: string) => void;
  textValue: string;
  className?: string;
  style?: CSSProperties;
  details?: boolean;
  menu: (actions: ReturnType<typeof useConversationRowActions>) => ContextMenuSections;
  lead?: ReactNode;
  trailing?: ReactNode;
  notice?: ReactNode;
  children: ReactNode;
};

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
  const fold = useRunFold(ticket);
  const render = useRowDrag(ticket.key);
  const end = fold.count ? <RunsPill fold={fold}>{trailing}</RunsPill> : trailing;

  return (
    <>
      <GridListItem
        id={ticket.key}
        textValue={textValue}
        ref={currentRow(selected)}
        className={['ticket-item', className, selected && 'selected'].filter(Boolean).join(' ')}
        style={style}
        render={render}
        data-details={details || undefined}
        {...{ [VIM.item]: true }}
        data-context-menu
        data-trailing={end ? true : undefined}
        {...actions.prefetch}
        onPress={press}
        onContextMenu={(event) => {
          // A dialog the row renders sits in a portal, and its right-clicks still bubble here.
          if (event.target instanceof Node && event.currentTarget.contains(event.target)) {
            openMenu?.(event, menu(actions));
          }
        }}
      >
        {lead}
        {children}
        {end}
        {notice}
        <ConversationRowDialogs ticket={ticket} actions={actions} />
      </GridListItem>
      <RunRows orchestrator={ticket} fold={fold} onSelect={onSelect} />
    </>
  );
};
