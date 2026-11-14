import {
  FRAME_GRID,
  type FrameCard,
  type FrameEntityCatalog,
  type FrameLayout,
} from '@visor/shared/frame';
import { centerOffset, firstRow, overlapping } from '@visor/shared/frame-layout';
import { type FC, type RefObject, useRef, useState } from 'react';
import { useDrop, useMove } from 'react-aria';
import { Button } from 'react-aria-components';

import { CardFace } from './CardFace';
import { type AreaChip, FrameStage, type StageTab } from './FrameStage';
import {
  CARD_DRAG,
  CARD_LABELS,
  cardName,
  cardPlace,
  cardVariant,
  dragCard,
  nudgeCard,
} from './layout-editor';
import type { FrameLive } from './use-frame-stream';

type DragMode = 'move' | 'resize';

type Drag = { card: FrameCard; mode: DragMode; dx: number; dy: number };

type Offset = { x: number; y: number };

type GridProps = {
  cards: FrameCard[];
  idle: boolean;
  /** Draws the cards in the middle of the space they leave, as a centered tab does on the frame. */
  center?: boolean;
  catalog?: FrameEntityCatalog;
  live: FrameLive;
  /** The header's tab names; the idle screen has none. */
  tabs: StageTab[];
  /** A photo from the album behind the idle screen's cards. */
  photo?: string;
  /** The look of the idle screen's panels over the photo. */
  panel?: Pick<FrameLayout, 'panelOpacity' | 'panelBlur'>;
  /** The rooms a tab's area chips name, which push its cards down as on the frame. */
  chips?: AreaChip[];
  /** The picked room, whose cards show packed. */
  area?: string | undefined;
  onArea?: (area: string | undefined) => void;
  picked: string | undefined;
  /** A card, or none when the screen itself is picked. */
  onPick: (id: string | undefined) => void;
  onChange: (cards: FrameCard[]) => void;
  /** A card from the library dropped at a cell. */
  onDrop?: (kind: string, cell: { x: number; y: number }) => void;
  onRemove: (id: string) => void;
  disabled: boolean;
};

const CELLS = Array.from({ length: FRAME_GRID.columns * FRAME_GRID.rows }, (_, index) => index);

// Pointer drags move or resize by whole cells, measured from where the drag started; an arrow key
// moves the card a cell, and Shift with it resizes.
const useDrag = ({ cards, idle, center = false, onChange }: GridProps) => {
  const grid = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag>();

  // A cell's width and height on screen; under a row of area chips the rows are shorter.
  const cellOf = () => {
    const box = grid.current?.getBoundingClientRect();

    return {
      width: (box?.width ?? 0) / FRAME_GRID.columns || 1,
      height: (box?.height ?? 0) / FRAME_GRID.rows || 1,
    };
  };

  const moved =
    drag &&
    dragCard(cards, drag.card, { dx: drag.dx, dy: drag.dy }, drag.mode, {
      idle,
      center,
    });

  const save = (card: FrameCard) =>
    onChange(cards.map((item) => (item.id === card.id ? card : item)));

  const handlers = {
    /** The pointer is `x` and `y` pixels from where the drag started. */
    move: (card: FrameCard, mode: DragMode, { x, y }: Offset) => {
      const cell = cellOf();

      setDrag({ card, mode, dx: x / cell.width, dy: y / cell.height });
    },
    end: () => {
      if (moved) save(moved);

      setDrag(undefined);
    },
    key: (card: FrameCard, mode: DragMode, { x, y }: Offset) =>
      save(nudgeCard(card, mode === 'move' ? { dx: x, dy: y } : { dw: x, dh: y }, idle)),
  };

  return { grid, handlers, moved };
};

type DragHandlers = ReturnType<typeof useDrag>['handlers'];

// A drag of the card, or of its corner, with the pointer or the arrow keys. A pointer drag measures
// from the card as it was when the drag started, since the card shown follows the drag.
const useCardMove = (card: FrameCard, mode: DragMode, drag: DragHandlers, onPick: () => void) => {
  const start = useRef({ card, x: 0, y: 0 });

  return useMove({
    onMoveStart: ({ pointerType }) => {
      start.current = { card, x: 0, y: 0 };

      if (pointerType !== 'keyboard') onPick();
    },
    onMove: ({ pointerType, deltaX, deltaY, shiftKey }) => {
      if (pointerType === 'keyboard')
        return drag.key(card, shiftKey ? 'resize' : mode, { x: deltaX, y: deltaY });

      const { x, y } = start.current;

      start.current = { ...start.current, x: x + deltaX, y: y + deltaY };
      drag.move(start.current.card, mode, start.current);
    },
    onMoveEnd: ({ pointerType }) => {
      if (pointerType !== 'keyboard') drag.end();
    },
  }).moveProps;
};

type CardProps = {
  card: FrameCard;
  catalog?: FrameEntityCatalog;
  live: FrameLive;
  picked: boolean;
  overlap: boolean;
  /** How far the centered page draws its cards from their saved cells. */
  offset: Offset;
  onPick: () => void;
  onRemove: () => void;
  drag: DragHandlers;
  disabled: boolean;
};

// A card as the frame would place it, with its name, icon and what it shows at this size.
const GridCard: FC<CardProps> = (props) => {
  const { card, catalog, live, picked, overlap, offset, onPick, onRemove, drag, disabled } = props;

  const entity = catalog?.entities.find((item) => item.id === card.entity);

  const name = card.title ?? cardName(card, catalog, CARD_LABELS, live.servers?.systems);

  const variant = cardVariant(card);
  const moveProps = useCardMove(card, 'move', drag, onPick);
  const resizeProps = useCardMove(card, 'resize', drag, onPick);

  return (
    <Button
      className="frame-grid-card"
      style={cardPlace({ ...card, x: card.x + offset.x, y: card.y + offset.y })}
      data-picked={picked ? '' : undefined}
      data-overlap={overlap ? '' : undefined}
      data-vim-item
      aria-pressed={picked}
      aria-label={[
        name,
        `${card.w} by ${card.h} cells at column ${card.x + 1}, row ${card.y + 1}`,
        variant,
        overlap && 'overlapping another card',
      ]
        .filter(Boolean)
        .join(', ')}
      onFocus={onPick}
      onPress={onPick}
      onPointerDown={disabled ? undefined : moveProps.onPointerDown}
      onKeyDown={(event) => {
        if (disabled) return event.continuePropagation();

        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault();
          onRemove();

          return;
        }

        moveProps.onKeyDown?.(event);

        if (!event.isDefaultPrevented()) event.continuePropagation();
      }}
    >
      <CardFace card={card} {...(entity ? { option: entity } : {})} name={name} live={live} />
      <span
        className="frame-grid-resize"
        aria-hidden="true"
        onPointerDown={disabled ? undefined : resizeProps.onPointerDown}
      />
    </Button>
  );
};

// A card from the library dropped on the grid, at the cell under the pointer as the grid draws it.
const useCardDrop = (grid: RefObject<HTMLDivElement | null>, onDrop: GridProps['onDrop']) =>
  useDrop({
    ref: grid,
    getDropOperation: (types) => (types.has(CARD_DRAG) && onDrop ? 'copy' : 'cancel'),
    onDrop: async ({ items, x, y }) => {
      const [item] = items;

      if (item?.kind !== 'text' || !item.types.has(CARD_DRAG)) return;

      const box = grid.current?.getBoundingClientRect();
      const width = (box?.width ?? 0) / FRAME_GRID.columns || 1;
      const height = (box?.height ?? 0) / FRAME_GRID.rows || 1;

      onDrop?.(await item.getText(CARD_DRAG), {
        x: Math.floor(x / width),
        y: Math.floor(y / height),
      });
    },
  });

/**
 * One screen's 16 by 10 grid at the frame's real size, scaled to fit: drag a card to move it and its corner to resize it,
 * both snapping to cells; arrow keys move the focused card a cell and Shift with them resizes it.
 * Cards that overlap show in danger, and a tab's header row stays clear.
 */
export const GridEditor: FC<GridProps> = (props) => {
  const { cards, idle, catalog, live, tabs, photo, picked, onPick, onRemove, disabled } = props;

  const { grid, handlers, moved } = useDrag(props);

  const shown = cards.map((card) => (card.id === moved?.id ? moved : card));
  const clashes = overlapping(shown);

  // From the cards as dragged, so what shows while one moves is where it stays once let go.
  const offset = props.center ? centerOffset(shown, firstRow(idle)) : { x: 0, y: 0 };

  // The cells move with the cards, so a dragged card snaps to the lines it lands on.
  const cellsShift = `translate(${(offset.x / FRAME_GRID.columns) * 100}%, ${(offset.y / FRAME_GRID.rows) * 100}%)`;

  const { dropProps, isDropTarget } = useCardDrop(grid, props.onDrop);

  return (
    <FrameStage
      {...(idle
        ? photo
          ? { photo, ...(props.panel ? { panel: props.panel } : {}) }
          : {}
        : { tabs })}
      {...(live.weather?.now ? { weather: live.weather.now } : {})}
      {...(props.chips?.length
        ? {
            chips: props.chips,
            area: props.area,
            ...(props.onArea ? { onArea: props.onArea } : {}),
          }
        : {})}
    >
      <div
        {...dropProps}
        ref={grid}
        className="frame-grid"
        role="group"
        aria-label="Cards on the screen"
        data-drop-target={isDropTarget ? '' : undefined}
        data-chips={props.chips?.length ? '' : undefined}
        data-vim-list
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) onPick(undefined);
        }}
      >
        <div
          className="frame-grid-cells"
          aria-hidden="true"
          style={offset.x || offset.y ? { transform: cellsShift } : undefined}
        >
          {CELLS.map((cell) => (
            <span key={cell} />
          ))}
        </div>
        {shown.map((card) => (
          <GridCard
            key={card.id}
            card={card}
            catalog={catalog}
            picked={card.id === picked}
            overlap={clashes.has(card.id)}
            offset={offset}
            onPick={() => onPick(card.id)}
            onRemove={() => onRemove(card.id)}
            drag={handlers}
            live={live}
            disabled={disabled}
          />
        ))}
      </div>
    </FrameStage>
  );
};
