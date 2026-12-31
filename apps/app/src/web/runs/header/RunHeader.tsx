import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { hasStages, isChat, PUSH_HOLD, TICKET_KINDS } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { ConversationTodo } from '@visor/shared/todos/todos';
import { ChevronDown, Hand, Heading, SlidersHorizontal } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { ConnectedTab } from '~/web/browser/extension/ConnectedTab';
import { LinkedFromLink } from '~/web/chats/LinkedFromLink';
import { useLinkedItems } from '~/web/linked/linked-items';
import { LinkedPill } from '~/web/linked/LinkedPill';
import { OrchestratorBadge, RunOfLink } from '~/web/orchestration/Marks';
import type { SidePaneVisibility } from '~/web/runs/side-panes/state';
import { StageControl } from '~/web/runs/stages/StageControl';
import { usePaneJump } from '~/web/vim/usePaneJump';
import { RunsInTag } from '~/web/vms/RunsInTag';

import { runHeaderProps } from './header-pane';
import '../assets/header.css';

type Switcher = { onOpen: () => void; unseen: number };

type RunTitleProps = { ticket: Ticket; switcher?: Switcher };

const RunTitle: FC<RunTitleProps> = ({ ticket: { key, summary }, switcher }) => {
  const title = (
    <span title={summary} data-run-title={key}>
      {summary}
    </span>
  );

  if (!switcher) return <h1>{title}</h1>;

  return (
    <h1>
      <Button className="run-title-switch" aria-haspopup="dialog" onPress={switcher.onOpen}>
        {title}
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      {switcher.unseen > 0 && (
        <span className="run-title-unseen">
          <span className="mono">{switcher.unseen}</span> unseen
        </span>
      )}
    </h1>
  );
};

const PushHold: FC = () => (
  <span className="push-hold" title={PUSH_HOLD.about}>
    <Hand size={14} aria-hidden="true" />
    <span>{PUSH_HOLD.title}</span>
  </span>
);

const caption = (ticket: Ticket) =>
  ticket.source === 'local' ? `Local · ${TICKET_KINDS[ticket.kind].label}` : ticket.key;

type RunLinksProps = {
  ticket: Ticket;
  todos?: ConversationTodo[];
  agents?: StageAgentProgress[];
  browserPane?: SidePaneVisibility;
};

const RunLinks: FC<RunLinksProps> = ({ ticket, todos = [], agents = [], browserPane }) => {
  const items = useLinkedItems(ticket, browserPane);
  const bare = !items.count && !hasStages(ticket) && !isChat(ticket);

  return (
    <div className="run-links" data-run-shape="links">
      <StageControl ticket={ticket} todos={todos} agents={agents} />
      <LinkedPill items={items} />
      {bare && <span className="mono ticket-key">{caption(ticket)}</span>}
      {ticket.pushHold && <PushHold />}
      <RunsInTag ticket={ticket} />
      {ticket.lane === 'split' && <OrchestratorBadge />}
      {ticket.linkedFrom && <LinkedFromLink from={ticket.linkedFrom} />}
      {ticket.runOf && <RunOfLink runOf={ticket.runOf} />}
      <ConnectedTab conversationKey={ticket.key} />
    </div>
  );
};

type RunHeaderProps = RunLinksProps & {
  navigation?: ReactNode;
  switcher?: Switcher;
  children?: ReactNode;
};

export const RunHeader: FC<RunHeaderProps> = ({ navigation, switcher, children, ...links }) => {
  const jump = usePaneJump({ leader: 'leader.go-run-header', icon: Heading });

  const toolbarJump = usePaneJump({
    leader: 'leader.go-conversation-toolbar',
    icon: SlidersHorizontal,
  });

  return (
    <header className="run-header" data-run-shape="header" data-panel-heading>
      <div className="run-header-main" {...runHeaderProps} {...jump}>
        {navigation}
        <RunTitle ticket={links.ticket} switcher={switcher} />
        <RunLinks {...links} />
      </div>
      <div className="run-header-tools" {...runHeaderProps} {...toolbarJump}>
        {children}
      </div>
    </header>
  );
};
