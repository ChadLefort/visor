import type { CouncilMember } from '@visor/shared/agents/council';
import type { FC } from 'react';

import './assets/council.css';

type CouncilDiffProps = { diff: NonNullable<CouncilMember['diff']> };

export const CouncilDiff: FC<CouncilDiffProps> = ({ diff: { added, removed, files } }) => (
  <span className="council-diff">
    <span className="council-diff-added">+{added}</span>{' '}
    <span className="council-diff-removed">-{removed}</span>, {files}{' '}
    {files === 1 ? 'file' : 'files'}
  </span>
);
