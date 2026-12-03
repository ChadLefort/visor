import { useQuery } from '@tanstack/react-query';
import type { Message } from '@visor/shared/types';
import { canCarryOn } from '@visor/shared/workflow/orchestration';
import type { Run } from '@visor/shared/workflow/orchestration';
import { StatusIcon } from '@visor/ui/feedback/ui';
import { useState } from 'react';
import type { FC } from 'react';
import { Link } from 'react-aria-components';

import { snapshotOptions } from '~/web/data/snapshots';
import { InstanceUnanswered } from '~/web/instances/InstanceUnanswered';
import { Markdown } from '~/web/shared/markdown/Markdown';

import { CarryOnDialog } from './CarryOnDialog';
import { runStatus, runTitle } from './runs';
import { useOpenRun } from './useOpenRun';
import './assets/run-report.css';

type RunReportProps = {
  message: Message;
  run: NonNullable<Message['run']>;
  ticketKey?: string;
};

type CarryOnLinkProps = { ticketKey: string; runKey: string };

const CarryOnLink: FC<CarryOnLinkProps> = ({ ticketKey, runKey }) => {
  const [carrying, setCarrying] = useState<Run>();

  const current = useQuery({
    ...snapshotOptions(ticketKey),
    select: (snapshot) => snapshot.split?.runs.find((run) => run.key === runKey),
  }).data;

  if (!current || !canCarryOn(current)) return null;

  return (
    <>
      <Link className="run-report-open" onPress={() => setCarrying(current)}>
        Carry on
      </Link>
      <CarryOnDialog
        orchestrator={ticketKey}
        run={carrying}
        onClose={() => setCarrying(undefined)}
      />
    </>
  );
};

export const RunReport: FC<RunReportProps> = ({ message, run, ticketKey }) => {
  const opener = useOpenRun();
  const { status, label } = runStatus(run);

  return (
    <div className="message message-agent-report">
      <span className="message-avatar run-report-avatar">
        <StatusIcon status={status} label={label} />
      </span>
      <div className="message-body">
        <div className="message-heading">
          <strong>{runTitle(run)}</strong>
          <span className="badge">Run</span>
        </div>
        <div className="message-text">
          <Markdown text={message.text} highlightCode />
        </div>
        <span className="run-report-links">
          <Link className="run-report-open" onPress={() => opener.open(run)}>
            Open this run
          </Link>
          {ticketKey && <CarryOnLink ticketKey={ticketKey} runKey={run.key} />}
        </span>
        <InstanceUnanswered name={opener.unanswered} />
      </div>
    </div>
  );
};
