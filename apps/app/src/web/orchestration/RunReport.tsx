import type { Message } from '@visor/shared/types';
import { StatusIcon } from '@visor/ui/ui';
import type { FC } from 'react';
import { Link } from 'react-aria-components';

import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';
import { Markdown } from '@/web/shared/markdown/Markdown';

import { runStatus, runTitle } from './runs';
import { useOpenRun } from './useOpenRun';
import './assets/run-report.css';

type RunReportProps = { message: Message; run: NonNullable<Message['run']> };

/**
 * A run's report in its orchestrator's transcript, under the run's title and the instance it's on
 * when that isn't this one, with the way to it.
 */
export const RunReport: FC<RunReportProps> = ({ message, run }) => {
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
        <Link className="run-report-open" onPress={() => opener.open(run)}>
          Open this run
        </Link>
        <InstanceUnanswered name={opener.unanswered} />
      </div>
    </div>
  );
};
