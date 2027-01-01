import type { JiraBoard } from '@visor/shared/jira/jira-panel';
import { Bone, lineWidth, range, skeleton, TextBone, wave } from '@visor/ui/feedback/Skeleton';
import type { CSSProperties, FC, ReactNode } from 'react';

import { CountBone } from '~/web/panels/PageSkeletons';
import { heightOf, useRememberedHeights } from '~/web/shared/remembered-heights';

import { cardHeights, UNASSIGNED } from './board-shape';
import type { BoardShape } from './board-shape';
import './assets/board.css';
import '~/web/panels/assets/panels.css';
import './assets/jira.css';
import './assets/skeletons.css';

type SkeletonColumn = { title: string; heading: ReactNode };

const JiraCardSkeleton = ({ index, style }: { index: number; style?: CSSProperties }) => (
  <div className="board-card-row" style={wave(index)}>
    <div className="board-card jira-card" style={style}>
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

type ColumnSkeletonProps = SkeletonColumn & {
  board: JiraBoard;
  cards: number;
  position: number;
};

const ColumnSkeleton: FC<ColumnSkeletonProps> = ({ board, title, heading, cards, position }) => {
  const heights = useRememberedHeights(cardHeights(board, title));

  return (
    <section className="board-column">
      <h2>
        {heading}
        <CountBone count={cards} />
      </h2>
      <div className="board-card-list jira-card-bones">
        {range(cards).map((card) => (
          <JiraCardSkeleton key={card} index={position + card} style={heightOf(heights, card)} />
        ))}
      </div>
    </section>
  );
};

type JiraBoardSkeletonProps = {
  board: JiraBoard;
  columns: SkeletonColumn[];
  shape?: BoardShape;
};

export const JiraBoardSkeleton: FC<JiraBoardSkeletonProps> = ({ board, columns, shape }) => (
  <div className="board-columns jira-board" {...skeleton('Reading Jira')}>
    {columns.map((column, position) => (
      <ColumnSkeleton
        key={column.title}
        {...column}
        board={board}
        cards={shape?.columns[column.title] ?? 2}
        position={position}
      />
    ))}
  </div>
);

export const AssigneeBones: FC<{ names: readonly string[] }> = ({ names }) =>
  names.map((name, index) => {
    const size = name === UNASSIGNED ? 14 : 20;

    return (
      <span key={index} className="filter-chip filter-chip-person" aria-hidden="true">
        <Bone width={size} height={size} className="bone-round" />
        <span className="filter-chip-name">
          <TextBone text={name} />
        </span>
      </span>
    );
  });

const RESULTS = 3;

export const SearchSkeleton: FC = () => (
  <div className="page-skeleton" {...skeleton('Searching Jira')}>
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
