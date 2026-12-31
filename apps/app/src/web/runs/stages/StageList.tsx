import { lifecycleSteps } from '@visor/shared/chats/lifecycle-steps';
import type { Ticket, TicketStatus } from '@visor/shared/chats/ticket';
import { Check, MessageCircleQuestion, Minus, Pause, Square, TriangleAlert } from 'lucide-react';
import type * as React from 'react';
import { Button, Dialog, DialogTrigger, Popover } from 'react-aria-components';

import '../assets/stages.css';

const STAGE_ICONS = {
  completed: Check,
  skipped: Minus,
  approval: Pause,
  blocked: TriangleAlert,
  stopped: Square,
  waiting: MessageCircleQuestion,
};

type StageMarkerProps = { state: TicketStatus | 'skipped' | 'pending'; number: number };

const StageMarker: React.FC<StageMarkerProps> = ({ state, number }) => {
  if (state === 'pending') return number;

  if (state === 'running') return <span className="stage-current-dot" />;

  const Icon = STAGE_ICONS[state];

  return <Icon size={14} />;
};

type LifecycleStepsProps = { steps: ReturnType<typeof lifecycleSteps> };

const LifecycleSteps: React.FC<LifecycleStepsProps> = ({ steps }) => (
  // oxlint-disable-next-line react-doctor/no-redundant-roles -- Safari drops list semantics with list-style: none; the role restores them.
  <ol className="stages" role="list">
    {steps.map(({ id, label, state, current, statusLabel, reason }, index) => (
      <li
        key={id}
        className={`stage${current ? ' stage-current' : ''}`}
        data-state={state}
        aria-current={current ? 'step' : undefined}
      >
        <span className="stage-marker" aria-hidden="true">
          <StageMarker state={state} number={index + 1} />
        </span>
        <span className="stage-label">{label}</span>
        {state === 'skipped' ? (
          <DialogTrigger>
            <Button
              className="stage-state stage-skip-reason"
              aria-label={`Why ${label} was skipped`}
            >
              Skipped
            </Button>
            <Popover className="stage-reason" placement="bottom" offset={8}>
              <Dialog aria-label={`${label} skipped`}>
                <p>{reason ?? 'Not required for this ticket.'}</p>
              </Dialog>
            </Popover>
          </DialogTrigger>
        ) : statusLabel ? (
          <span className="stage-state">{statusLabel}</span>
        ) : (
          <span className="sr-only">
            {state === 'completed' ? 'Completed' : current ? 'In progress' : 'Not started'}
          </span>
        )}
      </li>
    ))}
  </ol>
);

type StageListProps = { ticket: Ticket };

export const StageList: React.FC<StageListProps> = ({ ticket }) => (
  <section className="stage-list" aria-label="Stage progress">
    <LifecycleSteps steps={lifecycleSteps(ticket)} />
  </section>
);
