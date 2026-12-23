import { lifecycleSteps } from '@visor/shared/chats/lifecycle-steps';
import { hasStages, isChat, supportsRepository, TICKET_KINDS } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { ChevronDown, Heading, Ticket as TicketIcon } from 'lucide-react';
import { Button } from 'react-aria-components';

import { LinkedFromLink } from '~/web/chats/LinkedFromLink';
import { TicketLinks } from '~/web/ci/TicketLinks';
import { OrchestratorBadge, RunOfLink } from '~/web/orchestration/Marks';
import { runHeaderProps } from '~/web/runs/header-pane';
import { usePaneJump } from '~/web/vim/usePaneJump';
import { RunsInTag } from '~/web/vms/RunsInTag';

import { Lifecycle } from './Lifecycle';
import './assets/header.css';

// A chat shows the key of the ticket its agent linked, or nothing, since the top bar already says
// Chat; a ticket shows its own key.
const headerKey = (ticket: Ticket) => {
  if (isChat(ticket)) return ticket.linkedTicket?.key;

  return ticket.source === 'local' ? `Local · ${TICKET_KINDS[ticket.kind].label}` : ticket.key;
};

export const RunHeader = ({ ticket }: { ticket: Ticket }) => {
  const linked = ticket.source !== 'local' || Boolean(ticket.linkedTicket);
  const key = headerKey(ticket);

  const jump = usePaneJump({ leader: 'leader.go-run-header', icon: Heading });

  return (
    <>
      <header className="run-header" data-run-shape="header" {...runHeaderProps} {...jump}>
        <div className="run-heading-row">
          <h1 title={ticket.summary} data-run-title={ticket.key}>
            {ticket.summary}
          </h1>
          <RunsInTag ticket={ticket} />
          {ticket.lane === 'split' && <OrchestratorBadge />}
          {key && (
            <span className="mono ticket-key">
              {linked && <TicketIcon size={14} aria-hidden="true" />}
              {key}
            </span>
          )}
          {ticket.linkedFrom && <LinkedFromLink from={ticket.linkedFrom} />}
          {ticket.runOf && <RunOfLink runOf={ticket.runOf} />}
          {supportsRepository(ticket) && <TicketLinks ticket={ticket} />}
        </div>
      </header>
      {hasStages(ticket) && <Lifecycle ticket={ticket} jump={jump} />}
    </>
  );
};

const currentStage = (ticket: Ticket) => {
  if (!hasStages(ticket)) return undefined;

  if (ticket.status === 'completed') return 'Completed';

  const step = lifecycleSteps(ticket).find((item) => item.current);

  return step?.statusLabel ? `${step.label} · ${step.statusLabel}` : step?.label;
};

type Switcher = { onOpen: () => void; unseen: number };

const titleMetaParts = (ticket: Ticket) => {
  const linked = isChat(ticket) ? ticket.linkedTicket : undefined;
  const key = linked?.key ?? headerKey(ticket);
  const detail = linked?.summary ?? currentStage(ticket);
  const title = [key, detail].filter(Boolean).join(' · ') || undefined;

  return { key, detail, title };
};

export const RunTitle = ({ ticket, switcher }: { ticket: Ticket; switcher?: Switcher }) => {
  const meta = titleMetaParts(ticket);

  const hasMeta =
    ticket.lane === 'split' ||
    Boolean(meta.key || meta.detail || ticket.linkedFrom || ticket.runOf || switcher?.unseen);

  const summary = (
    <span title={ticket.summary} data-run-title={ticket.key}>
      {ticket.summary}
    </span>
  );

  return (
    <span className="run-title" data-switch={switcher ? true : undefined}>
      {switcher ? (
        <Button className="run-title-switch" aria-haspopup="dialog" onPress={switcher.onOpen}>
          {summary}
          <ChevronDown size={14} aria-hidden="true" />
        </Button>
      ) : (
        summary
      )}
      {hasMeta && (
        <span className="run-title-meta" title={meta.title}>
          <TitleMeta ticket={ticket} meta={meta} />
          {Boolean(switcher?.unseen) && (
            <span className="run-title-unseen">
              <span className="mono">{switcher?.unseen}</span> unseen
            </span>
          )}
        </span>
      )}
    </span>
  );
};

const TitleMeta = ({
  ticket,
  meta: { key, detail, title },
}: {
  ticket: Ticket;
  meta: ReturnType<typeof titleMetaParts>;
}) => (
  <>
    {ticket.lane === 'split' && <OrchestratorBadge />}
    {!key && !detail && ticket.linkedFrom ? (
      <LinkedFromLink from={ticket.linkedFrom} />
    ) : (
      <>
        {ticket.runOf ? (
          <RunOfLink runOf={ticket.runOf} />
        ) : (
          <span className="mono" title={title}>
            {key}
          </span>
        )}
        {detail && (
          <span className="run-title-detail" title={title}>
            {' '}
            · {detail}
          </span>
        )}
      </>
    )}
  </>
);
