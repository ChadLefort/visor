import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/feedback/Skeleton';
import type { FC } from 'react';

import './assets/panels.css';
import './assets/page-skeletons.css';

type PageRowsSkeletonProps = {
  label: string;
  groups?: number[];
};

const RowSkeleton = ({ index }: { index: number }) => (
  <li style={wave(index)}>
    <span className="page-row">
      <Bone width={18} height={18} className="bone-round" />
      <span className="page-row-main">
        <span className="page-row-title">
          <Bone width={lineWidth(index + 1)} />
        </span>
        <span className="page-row-meta">
          <Bone width={28} />
          <Bone width={44} />
          <Bone width={180} />
          <Bone width={110} />
        </span>
      </span>
      <span className="page-row-side">
        <Bone width={96} height={24} className="bone-box" />
        <Bone width={110} />
      </span>
    </span>
  </li>
);

export const PageRowsSkeleton: FC<PageRowsSkeletonProps> = ({ label, groups = [3, 1] }) => (
  <div className="page-skeleton" {...skeleton(label)}>
    {groups.map((rows, group) => (
      <section key={group} className="page-card">
        <header className="page-card-heading">
          <Bone width={16} height={16} className="bone-icon" />
          <span className="mono">
            <Bone width={group ? 130 : 170} />
          </span>
        </header>
        <ul className="page-rows">
          {range(rows).map((row) => (
            <RowSkeleton key={row} index={group * 3 + row} />
          ))}
        </ul>
      </section>
    ))}
  </div>
);
