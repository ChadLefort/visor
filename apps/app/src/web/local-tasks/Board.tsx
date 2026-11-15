import { useNavigate, useSearch } from '@tanstack/react-router';
import type { Dashboard } from '@visor/shared/dashboard';
import type { LocalTask } from '@visor/shared/tasks/local-tasks';
import { BOARD_COLUMNS, boardCards, type MoveBoardCardInput } from '@visor/shared/tasks/task-board';
import { Button } from '@visor/ui/controls';
import { listOf, listValue } from '@visor/ui/search-params';
import { Plus } from 'lucide-react';
import { type FC, useEffect, useId, useRef, useState } from 'react';

import { ArchivedList } from '@/web/archive/ArchivedList';
import { BoardColumns } from '@/web/board/BoardColumn';
import { FilterBar, FilteredEmpty } from '@/web/shared/filters/FilterChips';
import { applyFilter, countFilters, includesText } from '@/web/shared/filters/filters';
import { useTypedFilter } from '@/web/shared/filters/useTypedFilter';
import { HelpTip } from '@/web/shared/HelpTip';

import { BOARD_FILTERS } from './board-filters';
import { useBoardMove } from './board-hooks';
import { useRememberLanes } from './board-lanes';
import { BoardLane } from './BoardLane';
import { LazyTaskEditor } from './LazyTaskEditor';
import './assets/board.css';

type BoardProps = {
  dashboard: Dashboard;
  onSelect: (key: string) => void;
  onDeleted?: (id: string) => void;
};

const useBoardMoves = () => {
  const board = useRef<HTMLElement>(null);
  const [moved, setMoved] = useState<{ id: string; column: string }>();
  const [focusTarget, setFocusTarget] = useState<string>();
  const actions = useBoardMove();

  useEffect(() => {
    if (!focusTarget || actions.pending) return;

    const row = Array.from(
      board.current?.querySelectorAll<HTMLElement>('[data-board-card]') ?? [],
    ).find((element) => element.dataset.boardCard === focusTarget);

    if (!row) return;

    row.focus();

    const frame = requestAnimationFrame(() =>
      row.querySelector<HTMLButtonElement>('[slot="drag"]')?.focus(),
    );

    return () => cancelAnimationFrame(frame);
  }, [focusTarget, actions.pending]);

  const move = (input: MoveBoardCardInput) => {
    setFocusTarget(input.id);
    setMoved(undefined);
    actions.submit(input, (result) => {
      if (result) setMoved({ id: input.id, column: input.column });
    });
  };

  return { board, actions, moved, move };
};

type BoardHeadingProps = {
  onNew: () => void;
};

const BoardHeading: FC<BoardHeadingProps> = ({ onNew }) => (
  <header className="board-heading" data-board-heading>
    <div>
      <div className="board-title">
        <h1 id="board-title">Board</h1>
        <HelpTip label="Board controls">
          Drag a handle to reorder or change lanes. With a keyboard: Enter to drag, Tab to a lane,
          arrows to a position, Enter to drop, Escape to cancel. Use the Move menu for touch. Moving
          never starts, approves or completes execution.
        </HelpTip>
      </div>
      <p>Highest priority first. Moving a card never starts work.</p>
    </div>
    <Button className="button button-quiet" data-board-new onPress={onNew}>
      <Plus size={18} />
      <span className="board-new-label">New local task</span>
    </Button>
  </header>
);

type BoardMoveStatusProps = Pick<ReturnType<typeof useBoardMoves>, 'actions' | 'moved'>;

const BoardMoveStatus: FC<BoardMoveStatusProps> = ({ actions, moved }) => {
  let message = '';

  if (actions.pending) message = 'Saving board position…';
  else if (moved) message = `Board position saved in ${moved.column}. Execution unchanged.`;

  return (
    <p className="board-move-status" role="status" aria-live="polite">
      {message}
    </p>
  );
};

const useBoardFilter = (dashboard: Dashboard) => {
  // The workspace renders the Board from the path, which can change before its route matches.
  const search: { show?: string | string[]; q?: string } = useSearch({ strict: false });
  const show = listOf(search.show);
  const navigate = useNavigate({ from: '/board' });

  const change = (next: { show?: string | string[]; q?: string }) => {
    void navigate({ search: (previous) => ({ ...previous, ...next }), replace: true });
  };

  const text = useTypedFilter(search.q ?? '', (next) => change({ q: next || undefined }));
  const filter = text.text;
  const setFilter = text.change;
  const setShow = (next: string[]) => change({ show: listValue(next) });
  const typed = boardCards(dashboard).filter((card) => includesText(filter, card.title, card.id));
  const cards = applyFilter(BOARD_FILTERS, typed, show);

  return { filter, setFilter, show, setShow, typed, cards };
};

// Archived tickets leave the lanes; the owner reaches them here, 50 at a time, folded until opened.
const BoardArchived: FC<Pick<BoardProps, 'dashboard' | 'onSelect'>> = ({ dashboard, onSelect }) => {
  const [collapsed, setCollapsed] = useState(true);
  const listId = useId();

  if (!dashboard.archivedTickets) return null;

  return (
    <section className="board-archived" aria-label="Archived tickets">
      <ArchivedList
        count={dashboard.archivedTickets}
        fold={{ collapsed, listId, onToggle: () => setCollapsed(!collapsed) }}
        kind="tickets"
        selected=""
        onSelect={onSelect}
      />
    </section>
  );
};

export const Board: FC<BoardProps> = ({ dashboard, onSelect, onDeleted }) => {
  const [editor, setEditor] = useState<LocalTask | 'new'>();
  const { board, actions, moved, move } = useBoardMoves();
  const { filter, setFilter, show, setShow, typed, cards } = useBoardFilter(dashboard);

  useRememberLanes(board);

  return (
    <section ref={board} className="task-board" aria-labelledby="board-title">
      <BoardHeading onNew={() => setEditor('new')} />
      <FilterBar
        what="the board"
        filter={filter}
        onFilter={setFilter}
        chips={{
          options: countFilters(BOARD_FILTERS, typed),
          total: typed.length,
          value: show,
          onChange: setShow,
        }}
      />
      {Boolean(filter || show.length) && !cards.length && <FilteredEmpty what="cards" />}
      <BoardMoveStatus actions={actions} moved={moved} />
      <BoardColumns>
        {BOARD_COLUMNS.map((column) => (
          <BoardLane
            key={column}
            column={column}
            cards={cards.filter((card) => card.column === column)}
            dashboard={dashboard}
            pending={actions.pending}
            onMove={move}
            onEdit={setEditor}
            onSelect={onSelect}
            onDeleted={(id) => {
              onDeleted?.(id);
              board.current?.querySelector<HTMLButtonElement>('[data-board-new]')?.focus();
            }}
          />
        ))}
      </BoardColumns>
      <BoardArchived dashboard={dashboard} onSelect={onSelect} />
      {editor && (
        <LazyTaskEditor
          key={editor === 'new' ? 'new' : `${editor.id}:${editor.revision}`}
          task={editor === 'new' ? undefined : editor}
          onClose={() => setEditor(undefined)}
        />
      )}
    </section>
  );
};
