import { useLocation } from '@tanstack/react-router';
import { pullId } from '@visor/shared/github/github';
import { needPage, NEEDS_YOU_TONES } from '@visor/shared/needs-you/needs-you';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import type { NeedDismissalMode } from '@visor/shared/needs-you/needs-you-dismissals';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { InstanceMark } from '@visor/ui/marks/InstanceMark';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { useRef, useState } from 'react';
import type { FC, RefObject } from 'react';
import { GridListItem } from 'react-aria-components';

import { ConversationRowContent } from '~/web/conversation-list/ConversationRowContent';
import { currentRow } from '~/web/conversation-list/row';
import { InstanceUnanswered } from '~/web/instances/InstanceUnanswered';
import { peeks } from '~/web/peek/subject';

import { needMenu } from './need-dismissals';
import { NeedIcon } from './NeedIcon';
import { useOpenNeed } from './needs-you-target';

const isCurrent = ({ target, instance }: NeedsYouItem, pathname: string) =>
  !instance && (target.kind === 'jira' || target.kind === 'pull') && pathname === needPage(target);

const needPeek = ({ target, instance }: NeedsYouItem) => {
  if (instance) return;

  if (target.kind === 'jira') return peeks('issue', target.key);

  if (target.kind === 'pull') return peeks('pull', pullId(target));
};

type NeedsYouRowProps = {
  item: NeedsYouItem;
  onNavigate?: () => void;
  onDismiss?: (item: NeedsYouItem, mode: NeedDismissalMode) => void;
};

type CalendarTooltipProps = { row: RefObject<HTMLDivElement | null>; open: boolean; text: string };

const CalendarTooltip: FC<CalendarTooltipProps> = ({ row, open, text }) => (
  <TooltipTrigger isOpen={open}>
    <Tooltip triggerRef={row} placement="end">
      {text}
    </Tooltip>
  </TooltipTrigger>
);

export const NeedsYouRow: FC<NeedsYouRowProps> = ({ item, onNavigate, onDismiss }) => {
  const current = useLocation({ select: (location) => isCurrent(item, location.pathname) });
  const { open, opening, unanswered } = useOpenNeed(onNavigate);
  const openMenu = useContextMenu();
  const row = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState(false);
  const { detail, instance } = item;
  const event = item.kind === 'event';
  const place = instance ? `, on ${instance.name}` : '';

  return (
    <GridListItem
      id={item.id}
      textValue={`${item.action}, ${item.label}, ${item.title}${place}`}
      aria-label={detail ? `${item.action} ${item.title}, ${detail}${place}` : undefined}
      ref={(node) => {
        row.current = node;
        currentRow(current)(node);
      }}
      className={`ticket-item needs-you-item ${current ? 'selected' : ''}`}
      data-tone={NEEDS_YOU_TONES[item.state]}
      isDisabled={opening}
      {...needPeek(item)}
      {...{ [VIM.item]: true }}
      data-context-menu={onDismiss ? true : undefined}
      onContextMenu={(event) => {
        if (onDismiss) openMenu?.(event, needMenu(item, onDismiss));
      }}
      onAction={() => open(item)}
      onHoverChange={setHovered}
    >
      {({ isFocusVisible }) => (
        <>
          <ConversationRowContent
            mark={<NeedIcon item={item} className="needs-you-mark" />}
            title={
              event ? (
                item.title
              ) : (
                <>
                  <span className="needs-you-action">{item.action}</span> {item.title}
                </>
              )
            }
            about={item.reason}
            note={event ? item.action : item.label}
          >
            {instance && <InstanceMark {...instance} />}
          </ConversationRowContent>
          <InstanceUnanswered name={unanswered} />
          {detail && <CalendarTooltip row={row} open={hovered || isFocusVisible} text={detail} />}
        </>
      )}
    </GridListItem>
  );
};
