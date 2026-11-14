import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { errorText } from '@visor/ui/api';
import type { FC } from 'react';

import { PullStateIcon, PullStatus } from './parts';
import { ticketPullsOptions } from './queries';
import './assets/github.css';

// The pull requests named after a Jira ticket, opened in the app.
export const TicketPulls: FC<{ ticket: string }> = ({ ticket }) => {
  const pulls = useQuery(ticketPullsOptions(ticket));

  return (
    <section className="page-aside-section">
      <h2>Pull requests</h2>
      {pulls.isPending && <p className="panel-muted">Looking on GitHub…</p>}
      {pulls.error && <p className="panel-muted">{errorText(pulls.error)}</p>}
      {pulls.data?.length === 0 && <p className="panel-muted">No pull request names {ticket}.</p>}
      {pulls.data && pulls.data.length > 0 && (
        <ul className="pull-stack-list">
          {pulls.data.map((pull) => {
            const [owner = '', repo = ''] = pull.repository.split('/');

            return (
              <li key={pull.url}>
                <Link
                  className="pull-stack-item"
                  to="/github/$owner/$repo/pull/$number"
                  params={{ owner, repo, number: String(pull.number) }}
                >
                  <PullStateIcon pull={pull} size={16} />
                  <span className="pull-stack-text">
                    <span className="pull-stack-title">{pull.title}</span>
                    <span className="pull-stack-meta">
                      {pull.repository}#{pull.number}
                      {' · '}
                      <PullStatus pull={pull} />
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
