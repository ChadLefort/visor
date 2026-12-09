import { useLocation } from '@tanstack/react-router';
import type { LinkMember } from '@visor/shared/link/link';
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

import { needMenu } from './need-dismissals';
import { NeedIcon } from './NeedIcon';
import { useOpenNeed } from './needs-you-target';

// Whether the row's Jira issue or pull request is the page open here. A calendar row opens a dialog,
// and a linked instance's row opens there, so neither is ever current.
const isCurrent = ({ target, instance }: NeedsYouItem, pathname: string) =>
  !instance && (target.kind === 'jira' || target.kind === 'pull') && pathname === needPage(target);

type NeedsYouRowProps = {
  item: NeedsYouItem;
  onNavigate?: () => void;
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

type PlaceProps = { instance?: LinkMember; unanswered?: string };

const Place: FC<PlaceProps> = ({ instance, unanswered }) => (
  <>
    {instance && (
      <span className="row-trailing">
        <InstanceMark {...instance} />
      </span>
    )}
    <InstanceUnanswered name={unanswered} />
  </>
);

export const NeedsYouRow: FC<NeedsYouRowProps> = ({ item, onNavigate, onDismiss }) => {
  const current = useLocation({ select: (location) => isCurrent(item, location.pathname) });
  const { open, opening, unanswered } = useOpenNeed(onNavigate);
  const openMenu = useContextMenu();
  const row = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState(false);
  const { detail, instance } = item;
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
      data-trailing={instance ? true : undefined}
      isDisabled={opening}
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
          <Place instance={instance} unanswered={unanswered} />
          {detail && <CalendarTooltip row={row} open={hovered || isFocusVisible} text={detail} />}
        </>
      )}
    </GridListItem>
  );
};
