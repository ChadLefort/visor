import type { Updates } from '@visor/shared/build/new-release';
import { SegmentedProgress } from '@visor/ui/feedback/SegmentedBar';
import { useState } from 'react';
import type { FC } from 'react';

import './assets/update-bar.css';

type UpdateBarProps = { name: string; machine: Updates['machines'][number] | undefined };

export const UpdateBar: FC<UpdateBarProps> = ({ name, machine }) => {
  const [gone, setGone] = useState(false);
  const done = machine?.state === 'updated';

  if (gone && !done) setGone(false);

  if (machine?.progress === undefined || gone) return null;

  return (
    <div className="update-bar" data-done={done || undefined} onAnimationEnd={() => setGone(true)}>
      <SegmentedProgress
        aria-label={`Update of ${name}`}
        value={machine.progress}
        color={machine.state === 'failed' ? 'var(--red)' : 'var(--accent)'}
      />
    </div>
  );
};
