import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { JiraIcon } from '@visor/ui/BrandIcons';
import type { FC } from 'react';

import { JiraStatus } from '~/web/jira/JiraStatus';
import { issueOptions } from '~/web/jira/queries';

// The Jira ticket the pull request is named after, opened in the app.
export const PullTicket: FC<{ ticket: string }> = ({ ticket }) => {
  const issue = useQuery(issueOptions(ticket)).data;

  return (
    <section className="page-aside-section">
      <h2>Jira</h2>
      <Link className="pull-stack-item" to="/jira/$key" params={{ key: ticket }}>
        <JiraIcon size={16} colored />
        <span className="pull-stack-text">
          <span className="pull-stack-title">{issue?.summary ?? ticket}</span>
          <span className="pull-stack-meta">
            {ticket}
            {issue && (
              <>
                {' · '}
                <JiraStatus status={issue.status} category={issue.statusCategory} inline />
              </>
            )}
          </span>
        </span>
      </Link>
    </section>
  );
};
