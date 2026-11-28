import { QueryClientProvider } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/dashboard';
import { HOME_GRID } from '@visor/shared/home-cards';
import { clampHomeBox } from '@visor/shared/home-grid';
import { viewById, type ViewId } from '@visor/shared/views';
import type { FC } from 'react';
import { mergeProps, useFocusRing, usePress } from 'react-aria';

import { HOME_GAP, HOME_ROW } from '~/web/home/home-card-size';
import { type HomeSources, useHomeSources } from '~/web/home/home-sources';
import { HomeCardView } from '~/web/home/HomeCardView';
import { useFrameWidth } from '~/web/settings/useFrameWidth';
import { useGridCard, useGridEdit } from '~/web/shared/grid-edit';

import { HOME_CARD_DRAG, type PlacedCard, presetOf, settle } from './home-edit';
import { usePreviewClient } from './preview-data';

// Home's grid at its widest, as the splash draws it: the preview lays it out the same and scales
// the whole of it down to fit, so every card has the room it has on Home.
const WIDTH = 1200;

const PITCH = {
  width: (WIDTH - (HOME_GRID.columns - 1) * HOME_GAP) / HOME_GRID.columns + HOME_GAP,
  height: HOME_ROW + HOME_GAP,
};

// Rows below the lowest card, to drag or drop a card into.
const SPARE_ROWS = 3;
const MIN_ROWS = 12;

const useHomeGridEdit = (props: GridPreviewProps) =>
  useGridEdit<PlacedCard>({
    columns: HOME_GRID.columns,
    // The grid is drawn scaled, so a cell is the grid's width on screen over Home's widest.
    measure: (grid) => {
      const scale = grid.getBoundingClientRect().width / WIDTH || 1;

      return { width: PITCH.width * scale, height: PITCH.height * scale };
    },
    clamp: (card) => ({ ...card, ...clampHomeBox(card) }),
    onChange: props.onChange,
    drop: { type: HOME_CARD_DRAG, onDrop: props.onDrop },
  });

type Edit = ReturnType<typeof useHomeGridEdit>['handlers'];

type CardProps = {
  card: PlacedCard;
  name: string;
  picked: boolean;
  dragging: boolean;
  hidden: ViewId | undefined;
  edit: Edit;
  onPick: () => void;
  onRemove: () => void;
  onRest: () => void;
  dashboard: Dashboard;
  sources: HomeSources;
};

// What a screen reader hears: the card, where it is and how big, and whether Home hides it.
const cardLabel = ({ card, name, hidden }: Pick<CardProps, 'card' | 'name' | 'hidden'>) =>
  [
    name,
    `${card.w} wide and ${card.h} tall at column ${card.x + 1}, row ${card.y + 1}`,
    presetOf(card),
    hidden && `hidden on Home while ${viewById(hidden).title} is off`,
  ]
    .filter(Boolean)
    .join(', ');

// A card as Home draws it at its size, inert, so a press picks it rather than opening what it lists.
// The button lies over the card rather than around it, since the cards hold buttons of their own.
const PreviewCard: FC<CardProps> = (props) => {
  const { card, picked, dragging, hidden, edit, onPick, onRemove, onRest } = props;
  const editProps = useGridCard(card, edit, { onPick, onRemove });
  const { focusProps, isFocusVisible } = useFocusRing();
  const { pressProps } = usePress({ onPress: onPick });

  return (
    <div
      className="hb-card"
      style={{ gridArea: `${card.y + 1} / ${card.x + 1} / span ${card.h} / span ${card.w}` }}
      data-picked={picked || undefined}
      data-dragging={dragging || undefined}
      data-hidden={hidden ? '' : undefined}
      data-focus-visible={isFocusVisible || undefined}
    >
      <HomeCardView
        card={card}
        size={{ w: card.w, h: card.h, cell: PITCH }}
        dashboard={props.dashboard}
        sources={props.sources}
        inert
      />
      <button
        {...mergeProps(focusProps, pressProps, {
          onFocus: onPick,
          onBlur: onRest,
          onPointerDown: editProps.onPointerDown,
          onKeyDown: editProps.onKeyDown,
        })}
        type="button"
        className="hb-card-press"
        data-home-card={card.id}
        data-vim-item
        aria-pressed={picked}
        aria-label={cardLabel(props)}
      >
        {hidden && <span className="hb-hidden">Hidden while {viewById(hidden).title} is off</span>}
        <span
          className="hb-resize"
          aria-hidden="true"
          onPointerDown={editProps.onResizePointerDown}
        />
      </button>
    </div>
  );
};

type GridPreviewProps = {
  /** Every card, boxed, in reading order. */
  cards: PlacedCard[];
  picked: string | undefined;
  name: (card: PlacedCard) => string;
  hiddenBy: (card: PlacedCard) => ViewId | undefined;
  dashboard: Dashboard;
  onPick: (id: string | undefined) => void;
  /** A card moved or resized, once let go or stepped by a key. */
  onChange: (card: PlacedCard) => void;
  /** Focus left a card, so what it was moved to saves now. */
  onRest: () => void;
  onRemove: (id: string) => void;
  /** A kind from the library dropped on a cell. */
  onDrop: (kind: string, cell: { x: number; y: number }) => void;
};

/*
 * Home's grid at Home's widest, scaled to fit: the cards as Home draws them, on its 12 columns and
 * 46 px rows. Drag a card to move it and its corner to resize it, by whole cells; arrow keys move
 * the focused card and Shift with them resizes it. The cards in the way move down as it goes, so
 * what shows while dragging is what's saved, and no two cards ever overlap.
 */
const Grid: FC<GridPreviewProps> = (props) => {
  const { cards, picked, name, hiddenBy, onPick, onRemove, onRest } = props;
  const sources = useHomeSources(props.dashboard);
  const { grid, dragged, handlers, dropProps, isDropTarget } = useHomeGridEdit(props);
  // The room there is, which Home's grid is scaled down to.
  const [width, measure] = useFrameWidth();
  const scale = Math.min(1, width / WIDTH || 1);
  const shown = dragged ? settle(cards, dragged) : cards;
  const rows = Math.max(MIN_ROWS, ...shown.map((card) => card.y + card.h + SPARE_ROWS));
  const height = rows * PITCH.height - HOME_GAP;

  return (
    <div ref={measure} className="hb-stage" style={{ height: height * scale }}>
      <div
        {...dropProps}
        ref={grid}
        className="home-cards hb-grid"
        data-layout="grid"
        role="group"
        aria-label="Cards on Home"
        data-drop-target={isDropTarget || undefined}
        data-vim-list
        style={{
          width: WIDTH,
          gridTemplateRows: `repeat(${rows}, ${HOME_ROW}px)`,
          transform: `scale(${scale})`,
        }}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) onPick(undefined);
        }}
      >
        <div className="hb-cells" aria-hidden="true">
          {Array.from({ length: rows * HOME_GRID.columns }, (_, cell) => (
            <span key={cell} />
          ))}
        </div>
        {shown.map((card) => (
          <PreviewCard
            key={card.id}
            card={card}
            name={name(card)}
            picked={card.id === picked}
            dragging={card.id === dragged?.id}
            hidden={hiddenBy(card)}
            edit={handlers}
            onPick={() => onPick(card.id)}
            onRemove={() => onRemove(card.id)}
            onRest={onRest}
            dashboard={props.dashboard}
            sources={sources}
          />
        ))}
      </div>
    </div>
  );
};

/** The grid in its own query cache, which holds sample readings until the owner's own arrive. */
export const GridPreview: FC<GridPreviewProps> = (props) => {
  const client = usePreviewClient();

  return (
    <QueryClientProvider client={client}>
      <Grid {...props} />
    </QueryClientProvider>
  );
};
