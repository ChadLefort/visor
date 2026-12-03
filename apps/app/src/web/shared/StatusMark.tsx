import type { WorkStage } from '@visor/shared/github/work-stage';
import { Check } from 'lucide-react';
import type { FC } from 'react';
import './assets/stage.css';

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
