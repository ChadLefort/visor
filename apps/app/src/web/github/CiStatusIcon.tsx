import { CHECK_STATE } from '@visor/shared/ci/checks';
import type { GithubCheckState } from '@visor/shared/github/github';
import { CircleCheck, CircleDashed, CircleMinus, CircleX, LoaderCircle } from 'lucide-react';
import type * as React from 'react';

const ICONS: Record<GithubCheckState, React.FC<{ size: number; className?: string }>> = {
  passed: CircleCheck,
  failed: CircleX,
  running: LoaderCircle,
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
      <Icon size={size} className={state === 'running' ? 'spin' : undefined} />
    </span>
  );
};
