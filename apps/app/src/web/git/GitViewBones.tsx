import { CodeLinesSkeleton } from '@visor/editor/code-view/CodeLinesSkeleton';
import { Bone, skeleton } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { IconSlot } from './GitSkeletons';

// The skeletons of Git's views in tabs and the window, which load with those views.

/** A changed file's first hunk: its bar with the hunk's actions over its lines. */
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
  /** Open to the whole message, as a commit's header starts with room to spare. */
  open: boolean;
  /** Hosted by an app whose own bar has the commit's actions. */
  hosted: boolean;
};

/** A commit's header before the commit: its line, and open, who and where it sits. */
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
