import type { Updates } from '@visor/shared/build/new-release';
import { SegmentedProgress } from '@visor/ui/feedback/SegmentedBar';
import type { FC } from 'react';

import './assets/update-bar.css';

type UpdateBarProps = { name: string; machine: Updates['machines'][number] | undefined };

export const UpdateBar: FC<UpdateBarProps> = ({ name, machine }) =>
  machine?.progress === undefined ? null : (
    <SegmentedProgress
      className="update-bar"
      aria-label={`Update of ${name}`}
      value={machine.progress}
      color={machine.state === 'failed' ? 'var(--red)' : 'var(--accent)'}
    />
  );
