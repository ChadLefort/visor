import { CHECK_STATE } from '@visor/shared/ci/checks';
import type { GithubCheckState } from '@visor/shared/github/github';
import { LoadingRing } from '@visor/ui/feedback/LoadingRing';
import { CircleCheck, CircleDashed, CircleMinus, CircleX } from 'lucide-react';
import type * as React from 'react';

import './assets/ci-status.css';

const RunningRing: React.FC<{ size: number }> = ({ size }) => <LoadingRing size={size} calm />;

const ICONS: Record<GithubCheckState, React.FC<{ size: number }>> = {
  running: RunningRing,
  passed: CircleCheck,
  failed: CircleX,
  neutral: CircleMinus,
  none: CircleDashed,
};

export const CiStatusIcon: React.FC<{ state: GithubCheckState; size?: number }> = ({
  state,
  size = 16,
}) => {
  const Icon = ICONS[state];

  return (
    <span className="ci-status" data-state={state} role="img" aria-label={CHECK_STATE[state].label}>
      <Icon size={size} />
    </span>
  );
};
