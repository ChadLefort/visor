import { stageNameOf } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { isRemote } from '@visor/shared/needs-you/listed-needs';
import type { AttentionItem, Need } from '@visor/shared/needs-you/listed-needs';
import { NEEDS_YOU_TONES } from '@visor/shared/needs-you/needs-you';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import type { NeedDismissalMode } from '@visor/shared/needs-you/needs-you-dismissals';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { InstanceMark } from '@visor/ui/marks/InstanceMark';
import { toast } from '@visor/ui/toasts/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ShieldCheck } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { InstanceUnanswered } from '~/web/instances/InstanceUnanswered';
import { itemView } from '~/web/router/workspace-state';
import { useTicketAction } from '~/web/runs/ticket-actions';
import { attentionPlace, attentionState, useOpenAttention } from '~/web/tickets/attention';
import { AttentionIcon } from '~/web/tickets/AttentionIcon';
import { needMenu } from '~/web/tickets/need-dismissals';
import { NeedIcon } from '~/web/tickets/NeedIcon';
import { useOpenNeed } from '~/web/tickets/needs-you-target';
import { NeedsMenu } from '~/web/tickets/NeedsMenu';

import { rowsThatFit, useHomeCardSize } from './home-card-size';
import { ConversationLink, HomeCard, HomeEmpty } from './HomeCard';
import { NeedsYouBones } from './HomeSkeleton';

type RowBodyProps = { title: ReactNode; detail: (string | false | undefined)[] };

const RowBody: FC<RowBodyProps> = ({ title, detail }) => {
  const parts = detail.filter((part): part is string => !!part);

  return (
    <span className="needs-you-row-body">
      <span className="home-row-text">{title}</span>
      {parts.length > 0 && (
        <span className="home-row-meta needs-you-detail mono">
          {parts.map((part) => (
            <span key={part}>{part}</span>
          ))}
        </span>
      )}
    </span>
  );
};

const ItemText: FC<{ item: AttentionItem }> = ({ item }) => (
  <>
    <AttentionIcon item={item} />
    <RowBody title={item.summary} detail={[attentionState(item), attentionPlace(item)]} />
  </>
);

const TicketRow: FC<{ item: Ticket; dashboard: Dashboard }> = ({ item, dashboard }) => {
  const action = useTicketAction(item.key);

  return (
    <li>
      <ConversationLink item={item} view={itemView(dashboard, item.key)}>
        <ItemText item={item} />
      </ConversationLink>
      {item.status === 'approval' && (
        <Button
          className="text-button home-start"
          isDisabled={action.isPending}
          onPress={() =>
            action.mutate(
              { action: 'approve', stage: item.stage },
              {
                onError: (error) =>
                  toast.error(`Couldn't start ${stageNameOf(item, item.stage)}`, { error }),
              },
            )
          }
        >
          Start {stageNameOf(item, item.stage)}
        </Button>
      )}
    </li>
  );
};

const RemoteRow: FC<{ item: AttentionItem }> = ({ item }) => {
  const { open, opening, unanswered } = useOpenAttention();

  return (
    <li>
      <Button
        className="home-row"
        data-status={item.status}
        isDisabled={opening}
        {...{ [VIM.item]: true }}
        onPress={() => open(item)}
      >
        <ItemText item={item} />
        {isRemote(item) && <InstanceMark {...item.instance} />}
      </Button>
      <InstanceUnanswered name={unanswered} />
    </li>
  );
};

type Dismiss = (item: NeedsYouItem, mode: NeedDismissalMode) => void;

type HandoffRowProps = { need: NeedsYouItem; onDismiss: Dismiss };

const HandoffRow: FC<HandoffRowProps> = ({ need, onDismiss }) => {
  const { open, opening, unanswered } = useOpenNeed();
  const openMenu = useContextMenu();

  return (
    <li data-context-menu onContextMenu={(event) => openMenu?.(event, needMenu(need, onDismiss))}>
      <Button
        className="home-row"
        data-tone={NEEDS_YOU_TONES[need.state]}
        isDisabled={opening}
        onPress={() => open(need)}
        {...{ [VIM.item]: true }}
      >
        <NeedIcon item={need} className="needs-you-mark" />
        <RowBody
          title={
            <>
              <span className="needs-you-action">{need.action}</span> {need.title}
            </>
          }
          detail={[need.label]}
        />
        {need.instance && <InstanceMark {...need.instance} />}
      </Button>
      <InstanceUnanswered name={unanswered} />
    </li>
  );
};

type NeedsYouCardProps = {
  needs: Need[];
  dashboard: Dashboard;
  onDismiss: Dismiss;
  loading?: boolean;
};

type NeedRowProps = { need: Need; dashboard: Dashboard; onDismiss: Dismiss };

type AttentionRowProps = { item: AttentionItem; dashboard: Dashboard };

export const AttentionRow: FC<AttentionRowProps> = ({ item, dashboard }) =>
  isRemote(item) || item.remoteWaiting ? (
    <RemoteRow item={item} />
  ) : (
    <TicketRow item={item} dashboard={dashboard} />
  );

const NeedRow: FC<NeedRowProps> = ({ need, dashboard, onDismiss }) =>
  need.kind === 'need' ? (
    <HandoffRow need={need.need} onDismiss={onDismiss} />
  ) : (
    <AttentionRow item={need.item} dashboard={dashboard} />
  );

type Leaving = { id: string; index: number };

const useKeepFocus = (shown: Need[]) => {
  const list = useRef<HTMLUListElement>(null);
  const empty = useRef<HTMLDivElement>(null);
  const leaving = useRef<Leaving>(undefined);
  const ids = shown.map((need) => need.id).join('\n');

  useEffect(() => {
    const gone = leaving.current;

    if (!gone || ids.split('\n').includes(gone.id)) return;

    leaving.current = undefined;

    if (document.activeElement && document.activeElement !== document.body) return;

    const rows = [...(list.current?.children ?? [])].flatMap(
      (row) => row.querySelector<HTMLElement>('.home-row') ?? [],
    );

    (rows[gone.index] ?? rows[gone.index - 1] ?? empty.current)?.focus();
  }, [ids]);

  return {
    list,
    empty,
    leave: (gone: Leaving) => {
      leaving.current = gone;
    },
  };
};

export const NeedsYouCard: FC<NeedsYouCardProps> = ({
  needs,
  dashboard,
  onDismiss,
  loading = false,
}) => {
  const rows = rowsThatFit(useHomeCardSize(), 'detail');
  const shown = needs.slice(0, rows);
  const { list, empty, leave } = useKeepFocus(shown);
  const waiting = loading && !needs.length;

  return (
    <HomeCard
      title="Needs you"
      icon={ShieldCheck}
      busy={waiting}
      link={
        needs.length > rows && (
          <NeedsMenu title="Needs you" needs={needs} placement="bottom end">
            <Button className="home-card-link" {...{ [VIM.stop]: true }}>
              All {needs.length}
            </Button>
          </NeedsMenu>
        )
      }
    >
      {needs.length > 0 ? (
        <ul ref={list} className="home-rows" {...{ [VIM.list]: 'controls' }}>
          {shown.map((need, index) => (
            <NeedRow
              key={need.id}
              need={need}
              dashboard={dashboard}
              onDismiss={(item, mode) => {
                leave({ id: need.id, index });
                onDismiss(item, mode);
              }}
            />
          ))}
        </ul>
      ) : waiting ? (
        <NeedsYouBones alone rows={rows} />
      ) : (
        <HomeEmpty
          ref={empty}
          icon={ShieldCheck}
          title="All clear"
          detail="Nothing needs you right now."
        />
      )}
    </HomeCard>
  );
};
