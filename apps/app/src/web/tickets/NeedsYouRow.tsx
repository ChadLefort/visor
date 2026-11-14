import { useLocation } from '@tanstack/react-router';
import type { NeedsYouItem, NeedsYouTarget } from '@visor/shared/needs-you';
import type { NeedDismissalMode } from '@visor/shared/needs-you-dismissals';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { type FC, type RefObject, useRef, useState } from 'react';
import { GridListItem } from 'react-aria-components';

import { ConversationRowContent } from '@/web/conversation-list/ConversationRowContent';
import { currentRow } from '@/web/conversation-list/row';

import { needMenu } from './need-dismissals';
import { NeedIcon } from './NeedIcon';
import { useOpenTarget } from './needs-you-target';

// Where a Jira or pull request row's page is; a calendar row opens a dialog, so it's never current.
const targetPath = (target: NeedsYouTarget) => {
  if (target.kind === 'jira') return `/jira/${target.key}`;

  if (target.kind === 'pull') return `/github/${target.repository}/pull/${target.number}`;
};

type NeedsYouRowProps = {
  item: NeedsYouItem;
  onNavigate?: () => void;
  /** Dismiss or Don't suggest this, from the row's right-click menu. */
  onDismiss?: (item: NeedsYouItem, mode: NeedDismissalMode) => void;
};

type CalendarTooltipProps = { row: RefObject<HTMLDivElement | null>; open: boolean; text: string };

// A calendar row leaves its time out to give the title room, so the time shows on hover or focus.
const CalendarTooltip: FC<CalendarTooltipProps> = ({ row, open, text }) => (
  <TooltipTrigger isOpen={open}>
    <Tooltip triggerRef={row} placement="end">
      {text}
    </Tooltip>
  </TooltipTrigger>
);

/**
 * A Jira handoff or review request, which opens the issue or pull request to act on, or an event
 * starting soon or a due to-do, which opens it in Calendar or To-dos.
 */
export const NeedsYouRow: FC<NeedsYouRowProps> = ({ item, onNavigate, onDismiss }) => {
  const current = useLocation({
    select: (location) => location.pathname === targetPath(item.target),
  });

  const open = useOpenTarget(onNavigate);
  const openMenu = useContextMenu();
  const row = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState(false);
  const { detail } = item;

  return (
    <GridListItem
      id={item.id}
      textValue={`${item.action}, ${item.label}, ${item.title}`}
      aria-label={detail ? `${item.action} ${item.title}, ${detail}` : undefined}
      ref={(node) => {
        row.current = node;
        currentRow(current)(node);
      }}
      className={`ticket-item needs-you-item ${current ? 'selected' : ''}`}
      data-state={item.state}
      {...{ [VIM.item]: true }}
      data-context-menu={onDismiss ? true : undefined}
      onContextMenu={(event) => {
        if (onDismiss) openMenu?.(event, needMenu(item, onDismiss));
      }}
      onAction={() => open(item.target)}
      onHoverChange={setHovered}
    >
      {({ isFocusVisible }) => (
        <>
          <ConversationRowContent
            header={
              <>
                {!detail && <span className="mono">{item.label}</span>}
                <span className="ticket-item-marks">
                  <NeedIcon item={item} className="needs-you-mark" />
                </span>
              </>
            }
            summary={
              <>
                <span className="needs-you-action">{item.action}</span> {item.title}
              </>
            }
            detailClassName="needs-you-reason"
            detail={<>{item.reason}</>}
          />
          {detail && <CalendarTooltip row={row} open={hovered || isFocusVisible} text={detail} />}
        </>
      )}
    </GridListItem>
  );
};
