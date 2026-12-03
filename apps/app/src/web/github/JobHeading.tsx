import type { GithubCheckState } from '@visor/shared/github/github';
import { Button } from '@visor/ui/controls/controls';
import { RefreshCw } from 'lucide-react';
import type * as React from 'react';

import { CiStatusIcon } from './CiStatusIcon';

type JobHeadingProps = {
  name: string;
  workflow?: string;
  state: GithubCheckState;
  refreshing: boolean;
  onRefresh: () => void;
  children: React.ReactNode;
};

export const JobHeading: React.FC<JobHeadingProps> = ({
  name,
  workflow,
  state,
  refreshing,
  onRefresh,
  children,
}) => (
  <header className="checks-job-heading">
    <CiStatusIcon state={state} size={18} />
    <div>
      <h3>{name}</h3>
      <span>{workflow}</span>
    </div>
    <div className="checks-job-actions">
      <Button className="button button-quiet" isDisabled={refreshing} onPress={onRefresh}>
        <RefreshCw size={16} className={refreshing ? 'spin' : undefined} aria-hidden="true" />
        Refresh log
      </Button>
      {children}
    </div>
  </header>
);
