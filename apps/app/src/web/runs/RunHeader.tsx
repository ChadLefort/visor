import {
  hasStages,
  isChat,
  supportsRepository,
  type Ticket,
  TICKET_KINDS,
} from '@visor/shared/types';
import { Heading, Ticket as TicketIcon } from 'lucide-react';

import { LinkedFromLink } from '@/web/chats/LinkedFromLink';
import { TicketLinks } from '@/web/ci/TicketLinks';
import { OrchestratorBadge, RunOfLink } from '@/web/orchestration/Marks';
import { runHeaderProps } from '@/web/runs/header-pane';
import { usePaneJump } from '@/web/vim/usePaneJump';

import { Lifecycle } from './Lifecycle';
import { lifecycleSteps } from './lifecycle-steps';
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
      <header className="run-header" {...runHeaderProps} {...jump}>
        <div className="run-heading-row">
          <h1 title={ticket.summary} data-run-title={ticket.key}>
            {ticket.summary}
          </h1>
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

/**
 * Focus mode and phones drop the run header, so the conversation's heading names the item and its
 * stage, or for a chat another instance asked for with nothing else to say, where it came from, and
 * for a run, always.
 */
export const RunTitle = ({ ticket }: { ticket: Ticket }) => {
  const linked = isChat(ticket) ? ticket.linkedTicket : undefined;
  const key = linked?.key ?? headerKey(ticket);
  const detail = linked?.summary ?? currentStage(ticket);

  return (
    <span className="run-title">
      <span title={ticket.summary} data-run-title={ticket.key}>
        {ticket.summary}
      </span>
      <span className="run-title-meta">
        {ticket.lane === 'split' && <OrchestratorBadge />}
        {!key && !detail && ticket.linkedFrom ? (
          <LinkedFromLink from={ticket.linkedFrom} />
        ) : (
          <>
            {/* A run says where it came from in place of its key. */}
            {ticket.runOf ? (
              <RunOfLink runOf={ticket.runOf} />
            ) : (
              <span className="mono">{key}</span>
            )}
            {detail && ` · ${detail}`}
          </>
        )}
      </span>
    </span>
  );
};
