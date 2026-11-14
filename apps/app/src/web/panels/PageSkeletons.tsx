import { Bone, Lines, lineWidth, range, skeleton, wave } from '@visor/ui/Skeleton';
import type { FC, ReactNode } from 'react';

import './assets/panels.css';

type PageRowsSkeletonProps = {
  label: string;
  /** Rows in each card, one card per entry, like pull requests grouped by repository. */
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

/** Cards of rows, like GitHub's pull requests: a heading per card, then each row's title and meta. */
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

type DetailPageSkeletonProps = {
  label: string;
  /** The page's tabs, which are fixed, so they show for real. */
  tabs?: ReactNode;
  /** Lines in each card of the feed, like an opened pull request and its comments. */
  feed?: number[];
  /** The titles of the column beside the feed, which are fixed, so they show for real. */
  aside?: string[];
  /** Takes the feed's place, for a tab that isn't a feed, like a pull request's files. */
  children?: ReactNode;
};

const FeedCardSkeleton = ({ lines, index }: { lines: number; index: number }) => (
  <article className="feed-card" style={wave(index + 2)}>
    <header className="feed-card-heading">
      <Bone width={24} height={24} className="bone-round" />
      <Bone width={56} />
      <Bone width={index ? 80 : 140} />
    </header>
    <div className="feed-card-body">
      <Lines count={lines} offset={index * 2} />
    </div>
  </article>
);

const AsideSkeleton = ({ sections }: { sections: string[] }) => (
  <aside className="page-aside">
    {sections.map((title, index) => (
      <section key={title} className="page-aside-section" style={wave(index + 1)}>
        <h2>{title}</h2>
        <Bone width={lineWidth(index + 2)} />
      </section>
    ))}
  </aside>
);

/**
 * A pull request or Jira issue on its own page: the title and its meta line, the tabs, then the
 * feed of cards beside the aside's sections.
 */
export const DetailPageSkeleton: FC<DetailPageSkeletonProps> = ({
  label,
  tabs,
  feed = [4, 1, 2],
  aside,
  children,
}) => (
  <div className="page-skeleton" {...skeleton(label)}>
    <header className="pull-header">
      <div className="pull-header-text">
        <h1>
          <Bone width="58%" />
        </h1>
        <div className="pull-header-meta">
          <Bone width={72} height={30} className="bone-box" />
          <Bone width={300} />
          <Bone width={90} />
        </div>
      </div>
      <div className="page-actions">
        <Bone width={104} height={40} className="bone-box" />
        <Bone width={104} height={40} className="bone-box" />
      </div>
    </header>
    {tabs}
    {children ?? (
      <div className={aside ? 'page-columns' : undefined}>
        <div className="feed">
          {feed.map((lines, index) => (
            <FeedCardSkeleton key={index} lines={lines} index={index} />
          ))}
        </div>
        {aside && <AsideSkeleton sections={aside} />}
      </div>
    )}
  </div>
);
