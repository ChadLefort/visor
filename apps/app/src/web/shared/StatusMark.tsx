import type { WorkStage } from '@visor/shared/work-stage';
import { Check } from 'lucide-react';
import type { FC } from 'react';
import './assets/stage.css';

/** A status's mark: a check once approved, as GitHub shows an approving review, else its color's dot. */
export const StatusMark: FC<{ stage: WorkStage }> = ({ stage }) =>
  stage === 'approved' ? (
    <Check
      className="status-label-check"
      size={13}
      strokeWidth={3}
      aria-hidden="true"
      data-setting-label
    />
  ) : (
    <span className="status-label-dot" aria-hidden="true" data-setting-label />
  );
