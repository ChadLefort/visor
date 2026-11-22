import type { Dashboard } from '@visor/shared/dashboard';
import type { NeedsYouItem } from '@visor/shared/needs-you';
import type { NeedDismissalMode } from '@visor/shared/needs-you-dismissals';
import { stageNameOf, type Ticket } from '@visor/shared/types';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { Button } from '@visor/ui/controls';
import { InstanceMark } from '@visor/ui/InstanceMark';
import { toast } from '@visor/ui/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ShieldCheck } from 'lucide-react';
import { type FC, Fragment, type ReactNode, useEffect, useRef } from 'react';

import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';
import { chatView } from '@/web/router/workspace-state';
import { useTicketAction } from '@/web/runs/ticket-actions';
import {
  type AttentionItem,
  attentionPlace,
  attentionState,
  isRemote,
  useOpenAttention,
} from '@/web/tickets/attention';
import { AttentionIcon } from '@/web/tickets/AttentionIcon';
import { needMenu } from '@/web/tickets/need-dismissals';
import { NeedIcon } from '@/web/tickets/NeedIcon';
import type { Need } from '@/web/tickets/needs-you';
import { useOpenNeed } from '@/web/tickets/needs-you-target';
import { NeedsMenu } from '@/web/tickets/NeedsMenu';

import { rowsThatFit, useHomeCardSize } from './home-card-size';
import { ConversationLink, HomeCard, HomeEmpty } from './HomeCard';
import { NeedsYouBones } from './HomeSkeleton';

type RowBodyProps = { title: ReactNode; detail: (string | false | undefined)[] };

// A row's title, then its detail, like "Needs approval · TEST-428", kept whole: beside the title
// when both fit, else on a second line under the title.
const RowBody: FC<RowBodyProps> = ({ title, detail }) => {
  const parts = detail.filter((part): part is string => !!part);

  return (
    <span className="needs-you-row-body">
      <span className="home-row-text">{title}</span>
      {parts.length > 0 && (
        <span className="home-row-meta needs-you-detail mono">
          {/* Spaces between the parts, so a detail wider than the row breaks only between them. */}
          {parts.map((part, index) => (
            <Fragment key={part}>
              {index > 0 && ' '}
              <span>{part}</span>
            </Fragment>
          ))}
        </span>
      )}
    </span>
  );
};

// What it's doing comes first, then where it is.
const ItemText: FC<{ item: AttentionItem }> = ({ item }) => (
  <>
    <AttentionIcon item={item} />
    <RowBody title={item.summary} detail={[attentionState(item), attentionPlace(item)]} />
  </>
);

// An approval starts from here, as the stage it names.
const TicketRow: FC<{ item: Ticket; dashboard: Dashboard }> = ({ item, dashboard }) => {
  const action = useTicketAction(item.key);

  return (
    <li>
      <ConversationLink item={item} view={chatView(dashboard, item.key)}>
        <ItemText item={item} />
      </ConversationLink>
      {item.status === 'approval' && (
        <Button
          className="text-button home-start"
          isDisabled={action.isPending}
          onPress={() =>
            action.mutate(
              { action: 'approve' },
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

// An event starting soon, a due todo, a Jira handoff or a pull request, as the sidebar marks it,
// with the sidebar's right-click menu. A linked instance's ends with its mark and opens there.
const HandoffRow: FC<HandoffRowProps> = ({ need, onDismiss }) => {
  const { open, opening, unanswered } = useOpenNeed();
  const openMenu = useContextMenu();

  return (
    <li data-context-menu onContextMenu={(event) => openMenu?.(event, needMenu(need, onDismiss))}>
      <Button
        className="home-row"
        data-state={need.state}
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
  /** A source it reads hasn't answered yet, so with nothing listed it isn't all clear yet. */
  loading?: boolean;
};

type NeedRowProps = { need: Need; dashboard: Dashboard; onDismiss: Dismiss };

type AttentionRowProps = { item: AttentionItem; dashboard: Dashboard };

/** A chat or ticket's row, here or on a linked instance, opening where it lives. */
export const AttentionRow: FC<AttentionRowProps> = ({ item, dashboard }) =>
  // A chat whose chat on another instance waits on the owner opens that one, like a linked row.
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

/**
 * A dismissed row leaves once its write lands, taking focus with it. Focus goes on to the row now in
 * its place, else the one before, else the card's empty line.
 */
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

/** The first few of what needs the owner, and every one of them behind All. */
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
          <NeedsMenu needs={needs} placement="bottom end">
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
