import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/Skeleton';
import type { FC, ReactNode } from 'react';

import { CountBone, MenuTriggerBone, TextBone } from '@/web/panels/PageSkeletons';

import type { BoardShape } from './board-shape';
import '@/web/local-tasks/assets/board.css';
import '@/web/panels/assets/panels.css';
import './assets/jira.css';
import './assets/skeletons.css';

/** A board's columns, by title, with what each heading shows before its count. */
export type SkeletonColumn = { title: string; heading: ReactNode };

/** A card's bone, as tall as the card was last time when that's known. */
const JiraCardSkeleton = ({ index, height }: { index: number; height?: number }) => (
  <div className="board-card-row" style={wave(index)}>
    <div className="board-card jira-card" style={height ? { blockSize: height } : undefined}>
      <span className="jira-card-top">
        <span className="mono board-card-id">
          <Bone width={64} />
        </span>
      </span>
      <span className="jira-card-title bone-lines">
        <Bone width={lineWidth(index)} />
        <Bone width="42%" className="bone-narrow-line" />
      </span>
      <span className="jira-card-bottom">
        <span className="jira-card-assignee">
          <Bone width={22} height={22} className="bone-round" />
          <Bone width={88} />
        </span>
      </span>
    </div>
  </div>
);

type JiraBoardSkeletonProps = {
  columns: SkeletonColumn[];
  /** The board as it last loaded here, for how many cards each column had. */
  shape?: BoardShape;
};

/**
 * The board's columns are fixed, so they show for real around the bones of its cards: as many in
 * each as it held last time, each as tall, or two before it has loaded here.
 */
export const JiraBoardSkeleton: FC<JiraBoardSkeletonProps> = ({ columns, shape }) => (
  <div className="board-columns jira-board" {...skeleton('Reading Jira')}>
    {columns.map(({ title, heading }, position) => {
      const cards = shape?.columns[title] ?? 2;

      return (
        <section key={title} className="board-column">
          <h2>
            {heading}
            <CountBone count={cards} />
          </h2>
          <div className="board-card-list jira-card-bones">
            {range(cards).map((card) => (
              <JiraCardSkeleton
                key={card}
                index={position + card}
                height={shape?.heights?.[title]?.[card]}
              />
            ))}
          </div>
        </section>
      );
    })}
  </div>
);

/** The type menu and the people on the board, before the board says who and what they are. */
export const BoardFilterBones: FC<{ shape: BoardShape }> = ({ shape }) => (
  <>
    {shape.types && <MenuTriggerBone text="All types" />}
    <span className="jira-filters-divider" aria-hidden="true" />
    {shape.people.map((name, index) => (
      <span key={index} className="filter-chip filter-chip-person" aria-hidden="true">
        {/* Someone unassigned has a smaller icon in place of a photo. */}
        {name === 'Unassigned' ? (
          <Bone width={20} height={20} className="bone-round" />
        ) : (
          <Bone width={26} height={26} className="bone-round" />
        )}
        <span className="filter-chip-name">
          <TextBone text={name} />
        </span>
      </span>
    ))}
  </>
);

/** The backlog's count while the board is read, as wide as the one it had last time. */
export const BacklogCountBone: FC<{ count: number }> = ({ count }) => (
  <span className="filter-chip-count">
    <TextBone text={String(count)} />
  </span>
);

// The usual search: a few issues across a couple of statuses.
const RESULTS = 3;

/** Search results on their way: the status menu, then the card of issue rows. */
export const SearchSkeleton: FC = () => (
  <div className="page-skeleton" {...skeleton('Searching Jira')}>
    <MenuTriggerBone text="Status" />
    <ul className="page-card page-rows">
      {range(RESULTS).map((row) => (
        <li key={row} style={wave(row)}>
          <span className="page-row">
            <span className="mono jira-row-key">
              <Bone width={64} />
            </span>
            <span className="page-row-main">
              <span className="page-row-title">
                <Bone width={lineWidth(row + 1)} />
              </span>
              <span className="page-row-meta">
                <Bone width={88} />
                <Bone width={48} />
                <Bone width={96} />
              </span>
            </span>
            <span className="page-row-side">
              <span className="badge status-label">
                <Bone width={72} />
              </span>
            </span>
          </span>
        </li>
      ))}
    </ul>
  </div>
);
