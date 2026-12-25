import { blockerOf, failureOf, showsStageActivity } from '@visor/shared/chats/stage-activity';
import { stageNameOf } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { toast } from '@visor/ui/toasts/toast';
import { CircleDot, CirclePause, MessageCircleQuestion, Play, TriangleAlert } from 'lucide-react';
import type * as React from 'react';
import { Button } from 'react-aria-components';

import { ProvidersLink } from './model/ProvidersLink';
import { useTicketAction } from './ticket-actions';
import './assets/stage-activity.css';

const activityLabel = (ticket: Ticket) => {
  const stage = stageNameOf(ticket, ticket.stage);

  switch (ticket.status) {
    case 'approval':
      return `${stage} is ready to start`;
    case 'waiting':
      return 'Visor is waiting for your reply';
    case 'stopped':
      return `Stopped in ${stage}`;
    default:
      return `Working on ${stage}`;
  }
};

const ICONS: Partial<Record<Ticket['status'], React.FC<{ size: number }>>> = {
  approval: CirclePause,
  blocked: TriangleAlert,
  waiting: MessageCircleQuestion,
  stopped: CirclePause,
};

const ActivityIcon: React.FC<{ ticket: Ticket; size: number }> = ({ ticket, size }) => {
  const Icon = ICONS[ticket.status] ?? CircleDot;

  return <Icon size={size} />;
};

type StageActivityProps = { ticket: Ticket };

export const StageActivity: React.FC<StageActivityProps> = ({ ticket }) => {
  const action = useTicketAction(ticket.key);

  const failed = failureOf(ticket);
  const blocked = blockerOf(ticket);

  const failure = failed && (
    <section
      className="stage-activity"
      aria-label="Response failure"
      data-state="blocked"
      data-run-shape="stage"
    >
      <div className="stage-activity-label" role="alert">
        <TriangleAlert size={16} />
        <span>{failed.title}</span>
      </div>
      <p className="stage-activity-error">{failed.message}</p>
      <p className="stage-activity-detail">
        {failed.signIn ? (
          <>
            <ProvidersLink>Sign in again under Providers</ProvidersLink>, then send a message.
          </>
        ) : (
          failed.advice
        )}
      </p>
    </section>
  );

  if (!showsStageActivity(ticket)) return failure ?? null;

  // A failed response isn't working or waiting on a reply, but an approval or blocker still is.
  if (failure && (ticket.status === 'running' || ticket.status === 'waiting')) return failure;

  return (
    <>
      {failure}
      <section
        className="stage-activity"
        aria-label="Stage activity"
        data-state={ticket.status}
        data-run-shape="stage"
      >
        <div className="stage-activity-row">
          <div className="stage-activity-label" role="status">
            <ActivityIcon ticket={ticket} size={16} />
            <span>{blocked?.title ?? activityLabel(ticket)}</span>
          </div>
          {ticket.status === 'approval' && (
            <Button
              className="button button-approve"
              isDisabled={action.isPending}
              onPress={() =>
                action.mutate(
                  { action: 'approve', stage: ticket.stage },
                  {
                    onError: (error) =>
                      toast.error(`Couldn't start ${stageNameOf(ticket, ticket.stage)}`, { error }),
                  },
                )
              }
            >
              <Play size={14} />
              Start {stageNameOf(ticket, ticket.stage)}
            </Button>
          )}
        </div>
        {blocked?.message && (
          <>
            <p className="stage-activity-error">{blocked.message}</p>
            <p className="stage-activity-detail">{blocked.advice}</p>
          </>
        )}
      </section>
    </>
  );
};
