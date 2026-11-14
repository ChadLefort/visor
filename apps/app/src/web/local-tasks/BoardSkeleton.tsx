import { BOARD_COLUMNS } from '@visor/shared/tasks/task-board';
import { Bone, range, skeleton, wave } from '@visor/ui/Skeleton';

import './assets/board.css';

// Cards per lane, uneven so the board doesn't look stamped out.
const CARDS = [3, 2, 1, 2, 1];

const CardSkeleton = ({ index }: { index: number }) => (
  <div className="board-card-row" style={wave(index)}>
    <div className="board-card">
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

/** The Board while its code loads: its heading and lanes are fixed, so only the cards are bones. */
export const BoardSkeleton = () => (
  <section className="task-board" {...skeleton('Opening the board')}>
    <header className="board-heading" data-board-heading>
      <div>
        <div className="board-title">
          <h1>Board</h1>
        </div>
        <p>Highest priority first. Moving a card never starts work.</p>
      </div>
      <Bone width={150} height={40} className="bone-box" />
    </header>
    <div className="filter-bar">
      <Bone width={280} height={40} className="bone-box" />
    </div>
    <div className="board-columns">
      {BOARD_COLUMNS.map((column, lane) => (
        <section key={column} className="board-column">
          <h2>{column}</h2>
          <div className="board-card-list">
            {range(CARDS[lane % CARDS.length] ?? 1).map((card) => (
              <CardSkeleton key={card} index={lane + card} />
            ))}
          </div>
        </section>
      ))}
    </div>
  </section>
);
