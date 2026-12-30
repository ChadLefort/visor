import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/feedback/Skeleton';
import type { FC } from 'react';

import './assets/panels.css';
import './assets/page-skeletons.css';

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

export const PageRowsSkeleton: FC = () => (
  <div className="page-skeleton" {...skeleton('Opening')}>
    <section className="page-card">
      <header className="page-card-heading">
        <Bone width={16} height={16} className="bone-icon" />
        <span className="mono">
          <Bone width={170} />
        </span>
      </header>
      <ul className="page-rows">
        {range(4).map((row) => (
          <RowSkeleton key={row} index={row} />
        ))}
      </ul>
    </section>
  </div>
);
