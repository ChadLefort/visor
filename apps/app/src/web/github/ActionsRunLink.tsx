import { Link } from '@tanstack/react-router';
import { Workflow } from 'lucide-react';
import type * as React from 'react';

import { runRoute } from './route-params';

type ActionsRunLinkProps = {
  repository: string;
  runId: number;
  described?: boolean;
};

export const ActionsRunLink: React.FC<ActionsRunLinkProps> = ({ repository, runId, described }) => (
  <Link
    className="button button-quiet"
    to="/github/$owner/$repo/actions/runs/$id"
    params={runRoute(repository, runId)}
    aria-label={described ? 'Open the Actions run in Visor' : undefined}
  >
    <Workflow size={16} aria-hidden="true" />
    Actions run
  </Link>
);
