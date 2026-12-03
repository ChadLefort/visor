import { Link } from '@tanstack/react-router';
import type { GithubStack } from '@visor/shared/github/github';
import { GitBranch } from 'lucide-react';
import type { FC } from 'react';

import { PullStateIcon } from './parts';

type PullStackProps = { stack: GithubStack; owner: string; repo: string; current: number };

// Like GitHub's merge box: the top of the stack first, down to the branch it targets, on a
// timeline with each part's place in the stack.
export const PullStack: FC<PullStackProps> = ({ stack, owner, repo, current }) => (
  <section className="page-aside-section">
    <h2>Stack #{stack.number}</h2>
    <ol className="pull-stack-list pull-stack-timeline">
      {[...stack.pulls].reverse().map((pull) => (
        <li key={pull.number}>
          <span
            className="pull-stack-step"
            aria-label={`Part ${pull.position} of ${stack.pulls.length}`}
          >
            {pull.position}
          </span>
          <Link
            className="pull-stack-item"
            to="/github/$owner/$repo/pull/$number"
            params={{ owner, repo, number: String(pull.number) }}
            search={(previous) => ({ ...previous, tab: undefined })}
            aria-current={pull.number === current ? 'page' : undefined}
          >
            <PullStateIcon pull={pull} size={16} />
            <span className="pull-stack-text">
              <span className="pull-stack-title">{pull.title}</span>
              <span className="pull-stack-meta">
                #{pull.number} · <span className="mono">{pull.branch}</span>
              </span>
            </span>
          </Link>
        </li>
      ))}
      <li className="pull-stack-base">
        <span className="pull-stack-step">
          <GitBranch size={12} aria-hidden="true" />
        </span>
        <code className="branch-chip">{stack.base}</code>
      </li>
    </ol>
  </section>
);
