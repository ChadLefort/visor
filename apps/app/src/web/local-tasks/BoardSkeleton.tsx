import { BOARD_COLUMNS } from '@visor/shared/tasks/task-board';
import { Bone, skeleton, wave } from '@visor/ui/Skeleton';
import { Plus, Search } from 'lucide-react';

import { useLaneBones } from './board-lanes';
import './assets/board.css';

/** A card's bone, as tall as the card was last time when that's known. */
const CardSkeleton = ({ index, height }: { index: number; height: number }) => (
  <div className="board-card-row" style={wave(index)}>
    <div className="board-card" style={height ? { blockSize: height } : undefined}>
      <div className="board-card-labels">
        <Bone width={44} height={22} className="bone-box" />
        <Bone width={84} height={22} className="bone-box" />
      </div>
      <span className="board-card-open">
        <Bone width={index % 2 ? '64%' : '82%'} />
      </span>
      <div className="board-card-meta">
        <Bone width={90} />
      </div>
    </div>
  </div>
);

/**
 * The Board while its code or the dashboard loads: its heading, the filter's field and the lanes are
 * there, in the real ones' classes so a phone lays them out the same, and only the cards are bones,
 * as many in each lane as it last had and each as tall.
 */
export const BoardSkeleton = () => {
  const bones = useLaneBones();

  return (
    <section className="task-board" {...skeleton('Opening the board')}>
      <header className="board-heading" data-board-heading>
        <div>
          <div className="board-title">
            {/* Its id is what hides it on a phone, whose top bar names the page. */}
            <h1 id="board-title">Board</h1>
          </div>
          <p>Highest priority first. Moving a card never starts work.</p>
        </div>
        {/* New local task waits for the board, in the button's place. */}
        <span className="button button-quiet" aria-hidden="true">
          <Plus size={18} />
          <span className="board-new-label">New local task</span>
        </span>
      </header>
      <div className="filter-bar" aria-hidden="true">
        <span className="search-field search-field-inline">
          <Search size={17} />
          <Bone width="8em" />
        </span>
      </div>
      <div className="board-columns">
        {BOARD_COLUMNS.map((column, lane) => (
          <section key={column} className="board-column">
            <h2>{column}</h2>
            <div className="board-card-list">
              {bones(column).map((height, card) => (
                <CardSkeleton key={card} index={lane + card} height={height} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
};
