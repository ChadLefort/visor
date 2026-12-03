import { CodeLinesSkeleton } from '@visor/editor/code-view/CodeLinesSkeleton';
import { Bone, skeleton } from '@visor/ui/feedback/Skeleton';
import type { FC } from 'react';

import { IconSlot } from './GitSkeletons';

export const HunkBones: FC = () => (
  <div className="git-hunk" {...skeleton('Reading the diff')}>
    <div className="git-hunk-bar">
      <code>
        <Bone width="30%" />
      </code>
      <Bone width={92} height="var(--control-height)" className="bone-box" />
      <Bone width={120} height="var(--control-height)" className="bone-box" />
    </div>
    <CodeLinesSkeleton lines={8} />
  </div>
);

type CommitHeaderBonesProps = {
  open: boolean;
  hosted: boolean;
};

export const CommitHeaderBones: FC<CommitHeaderBonesProps> = ({ open, hosted }) => (
  <header
    className="git-commit-header"
    data-open={open || undefined}
    {...skeleton('Reading the commit')}
  >
    <div className="git-commit-line">
      <h2>
        <span className="git-commit-toggle">
          <Bone width={open ? 32 : 22} height={open ? 32 : 22} className="bone-round" />
          <span className="git-commit-subject">
            <Bone width="55%" />
          </span>
        </span>
      </h2>
      {!hosted && (
        <>
          <IconSlot />
          <IconSlot />
        </>
      )}
    </div>
    {open && (
      <div className="git-commit-who">
        <span>
          <Bone width="45%" />
        </span>
        <span className="git-commit-meta">
          <Bone width={48} />
          <Bone width={110} />
        </span>
      </div>
    )}
  </header>
);
