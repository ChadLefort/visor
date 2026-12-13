import { CHECK_STATE } from '@visor/shared/ci/checks';
import type { GithubCheckState } from '@visor/shared/github/github';
import { LoadingRing } from '@visor/ui/feedback/LoadingRing';
import { CircleCheck, CircleDashed, CircleMinus, CircleX } from 'lucide-react';
import type * as React from 'react';

const ICONS: Record<Exclude<GithubCheckState, 'running'>, React.FC<{ size: number }>> = {
  passed: CircleCheck,
  failed: CircleX,
  neutral: CircleMinus,
  none: CircleDashed,
};

export const CiStatusIcon: React.FC<{ state: GithubCheckState; size?: number }> = ({
  state,
  size = 16,
}) => {
  const Icon = state === 'running' ? LoadingRing : ICONS[state];

  return (
    <span className="ci-status" data-state={state} role="img" aria-label={CHECK_STATE[state].label}>
      <Icon size={size} />
    </span>
  );
};
