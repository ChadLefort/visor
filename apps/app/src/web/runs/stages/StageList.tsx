import { lifecycleSteps } from '@visor/shared/chats/lifecycle-steps';
import type { Ticket, TicketStatus } from '@visor/shared/chats/ticket';
import {
  Check,
  ChevronRight,
  MessageCircleQuestion,
  Minus,
  Pause,
  Square,
  TriangleAlert,
} from 'lucide-react';
import type { FC } from 'react';

import { StageResult } from './StageResult';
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

const StageMarker: FC<StageMarkerProps> = ({ state, number }) => {
  if (state === 'pending') return number;

  if (state === 'running') return <span className="stage-current-dot" />;

  const Icon = STAGE_ICONS[state];

  return <Icon size={14} />;
};

type Step = ReturnType<typeof lifecycleSteps>[number];

type StageLineProps = { step: Step; number: number };

const StageLine: FC<StageLineProps> = ({ step, number }) => {
  const { label, state, current, statusLabel } = step;
  const status = state === 'skipped' ? 'Skipped' : statusLabel;

  return (
    <>
      <span className="stage-marker" aria-hidden="true">
        <StageMarker state={state} number={number} />
      </span>
      <span className="stage-label">{label}</span>
      {status ? (
        <span className="stage-state">{status}</span>
      ) : (
        <span className="sr-only">
          {state === 'completed' ? 'Completed' : current ? 'In progress' : 'Not started'}
        </span>
      )}
    </>
  );
};

type StageRowProps = StageLineProps & { ticket: Ticket };

const StageRow: FC<StageRowProps> = ({ ticket, step, number }) => {
  const results = ticket.results.filter(({ stage }) => stage === step.id);
  const line = <StageLine step={step} number={number} />;

  if (!results.length) return <div className="stage-line">{line}</div>;

  return (
    <details open={step.current && step.state === 'blocked'}>
      <summary className="stage-line">
        {line}
        <ChevronRight size={14} className="stage-chevron" aria-hidden="true" />
      </summary>
      {results.map((result) => (
        <StageResult key={result.recordedAt} result={result} stages={ticket.stages} />
      ))}
    </details>
  );
};

type StageListProps = { ticket: Ticket };

export const StageList: FC<StageListProps> = ({ ticket }) => (
  <section className="stage-list" aria-label="Stage progress">
    {/* oxlint-disable-next-line react-doctor/no-redundant-roles -- Safari drops list semantics with list-style: none; the role restores them. */}
    <ol className="stages" role="list">
      {lifecycleSteps(ticket).map((step, index) => (
        <li
          key={step.id}
          className={`stage${step.current ? ' stage-current' : ''}`}
          data-state={step.state}
          aria-current={step.current ? 'step' : undefined}
        >
          <StageRow ticket={ticket} step={step} number={index + 1} />
        </li>
      ))}
    </ol>
  </section>
);
