import type { CouncilMember } from '@visor/shared/council';
import type { FC } from 'react';

import './assets/council.css';

type CouncilDiffProps = { diff: NonNullable<CouncilMember['diff']> };

/** A worker's changes in its worktree: "+42 -8, 3 files". */
export const CouncilDiff: FC<CouncilDiffProps> = ({ diff: { added, removed, files } }) => (
  <span className="council-diff">
    <span className="council-diff-added">+{added}</span>{' '}
    <span className="council-diff-removed">-{removed}</span>, {files}{' '}
    {files === 1 ? 'file' : 'files'}
  </span>
);
