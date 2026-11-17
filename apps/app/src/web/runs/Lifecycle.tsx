import type { Ticket, TicketStatus } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import {
  Check,
  ChevronRight,
  MessageCircleQuestion,
  Minus,
  Pause,
  Square,
  TriangleAlert,
} from 'lucide-react';
import type * as React from 'react';
import {
  Dialog,
  DialogTrigger,
  Disclosure,
  DisclosurePanel,
  Heading,
  Popover,
} from 'react-aria-components';

import { runHeaderProps } from '@/web/runs/header-pane';
import type { usePaneJump } from '@/web/vim/usePaneJump';

import { lifecycleSteps } from './lifecycle-steps';
import './assets/lifecycle.css';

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

type LifecycleProps = { ticket: Ticket };

/** The stages as a list, for the details panel wherever the header's strip isn't showing. */
export const StageList: React.FC<LifecycleProps> = ({ ticket }) => (
  <section className="stage-list" aria-label="Stage progress">
    <LifecycleSteps steps={lifecycleSteps(ticket)} />
  </section>
);

type RunLifecycleProps = LifecycleProps & { jump?: ReturnType<typeof usePaneJump> };

export const Lifecycle: React.FC<RunLifecycleProps> = ({ ticket, jump }) => {
  const steps = lifecycleSteps(ticket);
  const current = steps.find((step) => step.current);
  const label = ticket.status === 'completed' ? 'Completed' : (current?.label ?? 'Progress');

  const statusLabel = ticket.status === 'running' ? 'Running' : current?.statusLabel;

  return (
    <section className="lifecycle" aria-label="Development lifecycle" {...runHeaderProps} {...jump}>
      <div className="lifecycle-desktop">
        <LifecycleSteps steps={steps} />
      </div>
      <Disclosure className="lifecycle-mobile">
        <Heading level={2} className="lifecycle-heading">
          <Button
            slot="trigger"
            className="lifecycle-toggle"
            data-state={ticket.status}
            aria-label={`Stage progress: ${label}${statusLabel ? `, ${statusLabel}` : ''}`}
          >
            <span className="lifecycle-current-icon" aria-hidden="true">
              <StageMarker state={ticket.status} number={0} />
            </span>
            <span>{label}</span>
            {statusLabel && <span className="lifecycle-current-status">· {statusLabel}</span>}
            <ChevronRight size={16} className="lifecycle-chevron" aria-hidden="true" />
          </Button>
        </Heading>
        <DisclosurePanel className="lifecycle-panel">
          <LifecycleSteps steps={steps} />
        </DisclosurePanel>
      </Disclosure>
    </section>
  );
};
