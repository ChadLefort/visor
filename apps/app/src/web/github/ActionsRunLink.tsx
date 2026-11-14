import { Link } from '@tanstack/react-router';
import { Workflow } from 'lucide-react';
import type * as React from 'react';

type ActionsRunLinkProps = {
  repository: string;
  runId: number;
  /** Names where it goes, for a place that also links to GitHub. */
  described?: boolean;
};

export const ActionsRunLink: React.FC<ActionsRunLinkProps> = ({ repository, runId, described }) => {
  const [owner = '', repo = ''] = repository.split('/');

  return (
    <Link
      className="button button-quiet"
      to="/github/$owner/$repo/actions/runs/$id"
      params={{ owner, repo, id: String(runId) }}
      aria-label={described ? 'Open the Actions run in Visor' : undefined}
    >
      <Workflow size={16} aria-hidden="true" />
      Actions run
    </Link>
  );
};
