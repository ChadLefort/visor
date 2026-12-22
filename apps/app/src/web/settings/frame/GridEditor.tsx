import { CHIPS_CELL } from '@visor/frame-shared/layout/cards';
import { CARD_LABELS, cardName, cardVariant, dragCard } from '@visor/frame-shared/layout/editor';
import { centerOffset, clampCard, firstRow } from '@visor/frame-shared/layout/layout';
import { FRAME_GRID } from '@visor/frame-shared/wire/frame';
import type { FrameCard, FrameEntityCatalog, FrameLayout } from '@visor/frame-shared/wire/frame';
import { overlapping } from '@visor/shared/grid/grid';
import type { FC } from 'react';
import { ToggleButton } from 'react-aria-components';

import { useGridCard, useGridEdit } from '~/web/shared/grid-edit';

import { CardFace } from './CardFace';
import { FrameStage } from './FrameStage';
import type { AreaChip, StageTab } from './FrameStage';
import { CARD_DRAG, cardPlace } from './layout-editor';
import type { FrameLive } from './use-frame-stream';

type Offset = { x: number; y: number };

type GridProps = {
  cards: FrameCard[];
  idle: boolean;
  center?: boolean;
  catalog?: FrameEntityCatalog;
  live: FrameLive;
  tabs: StageTab[];
  photo?: string;
  panel?: Pick<FrameLayout, 'panelOpacity' | 'panelBlur'>;
  chips?: AreaChip[];
  area?: string | undefined;
  onArea?: (area: string | undefined) => void;
  picked: string | undefined;
  onPick: (id: string | undefined) => void;
  onChange: (cards: FrameCard[]) => void;
  onDrop?: (kind: string, cell: { x: number; y: number }) => void;
  onRemove: (id: string) => void;
  disabled: boolean;
};

const CELLS = Array.from({ length: FRAME_GRID.columns * FRAME_GRID.rows }, (_, index) => index);

// The frame's 16 by 10 cells, below a tab's header, with a centered page's drags landing where the
// block draws them; under a row of area chips the rows are shorter, as measured.
const useFrameGridEdit = ({ cards, idle, center = false, onChange, onDrop }: GridProps) =>
  useGridEdit<FrameCard>({
    columns: FRAME_GRID.columns,
    rows: FRAME_GRID.rows,
    clamp: (card) => clampCard(card, firstRow(idle)),
    place: (card, delta, mode) => dragCard(cards, card, delta, mode, { idle, center }),
    onChange: (card) => onChange(cards.map((item) => (item.id === card.id ? card : item))),
    ...(onDrop ? { drop: { type: CARD_DRAG, onDrop } } : {}),
  });

type GridHandlers = ReturnType<typeof useFrameGridEdit>['handlers'];

type CardProps = {
  card: FrameCard;
  catalog?: FrameEntityCatalog;
  live: FrameLive;
  picked: boolean;
  overlap: boolean;
  chips: boolean;
  offset: Offset;
  onPick: () => void;
  onRemove: () => void;
  edit: GridHandlers;
  disabled: boolean;
};

const GridCard: FC<CardProps> = (props) => {
  const { card, catalog, live, picked, overlap, chips, offset, onPick, onRemove, edit, disabled } =
    props;

  const entity = catalog?.entities.find((item) => item.id === card.entity);

  const name = card.title ?? cardName(card, catalog, CARD_LABELS, live.servers?.systems);

  const face = chips ? { ...card, cell: CHIPS_CELL } : card;
  const variant = cardVariant(face);
  const editProps = useGridCard(card, edit, { onPick, onRemove });

  return (
    <ToggleButton
      className="frame-grid-card"
      style={cardPlace({ ...card, x: card.x + offset.x, y: card.y + offset.y })}
      data-picked={picked ? '' : undefined}
      data-overlap={overlap ? '' : undefined}
      data-vim-item
      isSelected={picked}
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
      onPointerDown={disabled ? undefined : editProps.onPointerDown}
      onKeyDown={(event) => {
        if (disabled) return event.continuePropagation();

        editProps.onKeyDown(event);

        if (!event.isDefaultPrevented()) event.continuePropagation();
      }}
    >
      <CardFace card={face} {...(entity ? { option: entity } : {})} name={name} live={live} />
      <span
        className="frame-grid-resize"
        aria-hidden="true"
        onPointerDown={disabled ? undefined : editProps.onResizePointerDown}
      />
    </ToggleButton>
  );
};

export const GridEditor: FC<GridProps> = (props) => {
  const { cards, idle, catalog, live, tabs, photo, picked, onPick, onRemove, disabled } = props;

  const { grid, dragged, handlers, dropProps, isDropTarget } = useFrameGridEdit(props);

  const shown = cards.map((card) => (card.id === dragged?.id ? dragged : card));
  const clashes = overlapping(shown);

  // From the cards as dragged, so what shows while one moves is where it stays once let go.
  const offset = props.center ? centerOffset(shown, firstRow(idle)) : { x: 0, y: 0 };

  // The cells move with the cards, so a dragged card snaps to the lines it lands on.
  const cellsShift = `translate(${(offset.x / FRAME_GRID.columns) * 100}%, ${(offset.y / FRAME_GRID.rows) * 100}%)`;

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
            chips={Boolean(props.chips?.length)}
            offset={offset}
            onPick={() => onPick(card.id)}
            onRemove={() => onRemove(card.id)}
            edit={handlers}
            live={live}
            disabled={disabled}
          />
        ))}
      </div>
    </FrameStage>
  );
};
