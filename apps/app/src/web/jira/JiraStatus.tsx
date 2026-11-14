import type { JiraStatusCategory } from '@visor/shared/jira-panel';
import type { FC } from 'react';

import { StatusMark } from '@/web/shared/StatusMark';

import { statusStage } from './status';
import { useJiraBoard } from './useJiraBoard';

type JiraStatusProps = { status: string; category?: JiraStatusCategory };

// The status's lane mark, beside a name that already says the status.
export const JiraStatusDot: FC<JiraStatusProps> = ({ status, category }) => {
  const stage = statusStage(status, useJiraBoard(), category);

  return (
    <span className="status-label" data-stage={stage}>
      <StatusMark stage={stage} />
    </span>
  );
};

export const JiraStatus: FC<JiraStatusProps & { inline?: boolean }> = ({
  status,
  category,
  inline = false,
}) => {
  const stage = statusStage(status, useJiraBoard(), category);

  return (
    <span className={inline ? 'status-label' : 'badge status-label'} data-stage={stage}>
      <StatusMark stage={stage} />
      {status}
    </span>
  );
};
