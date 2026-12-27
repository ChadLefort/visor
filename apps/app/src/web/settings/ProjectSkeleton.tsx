import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/feedback/Skeleton';
import { FolderGit2 } from 'lucide-react';
import type { FC } from 'react';

import { heightOf, useRememberedHeights } from '~/web/shared/remembered-heights';

import { useRememberedCount } from './remembered-counts';

export const ProjectRowBones: FC<{ editable: boolean }> = ({ editable }) => {
  const count = useRememberedCount('projects', 1);
  const heights = useRememberedHeights('settings:projects');

  if (!count) {
    return (
      <p className="repository-list-empty" {...skeleton('Loading projects')}>
        <Bone width="70%" />
      </p>
    );
  }

  return (
    <ul className="repository-list" {...skeleton('Loading projects')}>
      {range(count).map((index) => (
        <li key={index} style={{ ...wave(index), ...heightOf(heights, index) }}>
          <FolderGit2 size={16} aria-hidden="true" />
          <span className="repository-name">
            <Bone width={lineWidth(index + 8)} />
            <span className="repository-detail">
              <Bone width={lineWidth(index + 2)} />
            </span>
          </span>
          {editable && <Bone width={36} height={36} className="bone-box" />}
        </li>
      ))}
    </ul>
  );
};
