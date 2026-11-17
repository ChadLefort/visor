import { type HomeCard, homeCardWidth } from '@visor/shared/home-cards';
import { viewById, type ViewId } from '@visor/shared/views';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import {
  type FC,
  type KeyboardEvent,
  lazy,
  type RefObject,
  Suspense,
  useId,
  useState,
} from 'react';
import { mergeProps, useDrag, useDrop, useFocusRing, usePress } from 'react-aria';

import { HOME_CARD_INFO } from '@/web/home/home-card-kinds';

import { type DropSpot, dropSpot, HOME_CARD_DRAG } from './home-edit';

/** What the preview does to Home's cards, each saved at once. */
export type PreviewActions = {
  onPick: (id: string | undefined) => void;
  onMove: (id: string, by: -1 | 1) => void;
  onResize: (id: string, by: -1 | 1) => void;
  onRemove: (id: string) => void;
  /** A card from the list or the preview dropped at a spot. */
  onDrop: (kind: string, spot: DropSpot) => void;
};

type PreviewCardProps = {
  card: HomeCard;
  /** The view off that hides it from Home, which dims it here. */
  hidden: ViewId | undefined;
  picked: boolean;
  drop: DropSpot;
  hint: string;
  actions: PreviewActions;
};

// Home's cards load in a chunk of their own: reached from this page directly, the icons they share
// with other pages regroup into Settings' first load.
const Face = lazy(() =>
  import('./PreviewFace').then((module) => ({ default: module.PreviewFace })),
);

const STEPS: Record<string, -1 | 1> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

const WIDTH_WORDS = { 1: 'one column', 2: 'two columns', 3: 'full width' };

// Arrows move the card through Home's order, Shift and arrows change its width, Delete removes it.
const cardKeys = (card: HomeCard, actions: PreviewActions) => (event: KeyboardEvent) => {
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault();
    actions.onRemove(card.id);

    return;
  }

  const step = STEPS[event.key];

  if (!step || event.altKey || event.metaKey || event.ctrlKey) return;

  event.preventDefault();

  if (event.shiftKey) actions.onResize(card.id, step);
  else actions.onMove(card.id, step);
};

// The card drawn as Home draws it, but inert, so a press picks it rather than opening what it lists.
const PreviewCard: FC<PreviewCardProps> = ({ card, hidden, picked, drop, hint, actions }) => {
  const { title } = HOME_CARD_INFO[card.kind];

  const { dragProps, isDragging } = useDrag({
    getItems: () => [{ [HOME_CARD_DRAG]: card.kind, 'text/plain': title }],
    getAllowedDropOperations: () => ['move'],
    // Arrow keys move it, so the keyboard needs no drag of its own.
    hasDragButton: true,
  });

  const { focusProps, isFocusVisible } = useFocusRing();
  const { pressProps } = usePress({ onPress: () => actions.onPick(card.id) });
  const width = homeCardWidth(card);

  return (
    <div
      {...mergeProps(dragProps, focusProps, pressProps, {
        onFocus: () => actions.onPick(card.id),
        onKeyDown: cardKeys(card, actions),
      })}
      className="hb-card"
      role="button"
      tabIndex={0}
      aria-pressed={picked}
      aria-label={`${title}, ${WIDTH_WORDS[width]}${hidden ? ', hidden' : ''}`}
      aria-describedby={hint}
      data-card={card.id}
      data-width={width}
      data-picked={picked || undefined}
      data-hidden={hidden ? '' : undefined}
      data-dragging={isDragging || undefined}
      data-drop={drop?.id === card.id ? drop.side : undefined}
      data-drop-across={(drop?.id === card.id && drop.across) || undefined}
      data-focus-visible={isFocusVisible || undefined}
      {...{ [VIM.item]: true }}
    >
      <div className="hb-face" inert>
        <Suspense fallback={<div className="card home-card" />}>
          <Face card={card} />
        </Suspense>
      </div>
      {hidden && <span className="hb-hidden">Hidden while {viewById(hidden).title} is off</span>}
    </div>
  );
};

// Each card's box in the grid, for where a drop lands.
const boxesIn = (grid: HTMLElement) => {
  const origin = grid.getBoundingClientRect();

  return [...grid.querySelectorAll<HTMLElement>('[data-card]')].map((element) => {
    const box = element.getBoundingClientRect();

    return {
      id: element.dataset.card ?? '',
      left: box.left - origin.left,
      top: box.top - origin.top,
      right: box.right - origin.left,
      bottom: box.bottom - origin.top,
    };
  });
};

// A card dragged from the list or the preview, landing beside the card nearest the pointer.
const usePreviewDrop = (
  grid: RefObject<HTMLDivElement | null>,
  onDrop: PreviewActions['onDrop'],
) => {
  const [spot, setSpot] = useState<DropSpot>();

  const where = (point: { x: number; y: number }) =>
    grid.current
      ? dropSpot(boxesIn(grid.current), point, grid.current.getBoundingClientRect().width)
      : undefined;

  const { dropProps, isDropTarget } = useDrop({
    ref: grid,
    getDropOperation: (types, allowed) =>
      types.has(HOME_CARD_DRAG) ? (allowed.includes('move') ? 'move' : 'copy') : 'cancel',
    // Only a new spot redraws the cards, not every move of the pointer.
    onDropMove: (event) => {
      const next = where(event);

      if (next?.id !== spot?.id || next?.side !== spot?.side) setSpot(next);
    },
    onDropExit: () => setSpot(undefined),
    onDrop: async ({ items, x, y }) => {
      setSpot(undefined);

      const [item] = items;

      if (item?.kind === 'text' && item.types.has(HOME_CARD_DRAG))
        onDrop(await item.getText(HOME_CARD_DRAG), where({ x, y }));
    },
  });

  return { dropProps, isDropTarget, spot };
};

type HomePreviewProps = {
  cards: readonly HomeCard[];
  hiddenBy: (card: HomeCard) => ViewId | undefined;
  picked: string | undefined;
  /** The cards' grid, which the page keeps focus in after a change. */
  grid: RefObject<HTMLDivElement | null>;
  actions: PreviewActions;
};

/** Home's cards as Home lays them out, to pick, drag, and move and size from the keyboard. */
export const HomePreview: FC<HomePreviewProps> = ({ cards, hiddenBy, picked, grid, actions }) => {
  const hint = useId();
  const { dropProps, isDropTarget, spot } = usePreviewDrop(grid, actions.onDrop);

  return (
    <div className="hb-preview">
      <div
        {...dropProps}
        ref={grid}
        className="home-cards hb-grid"
        role="group"
        aria-label="Cards on Home"
        data-drop-target={isDropTarget || undefined}
        {...{ [VIM.list]: true }}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) actions.onPick(undefined);
        }}
      >
        {cards.map((card) => (
          <PreviewCard
            key={card.id}
            card={card}
            hidden={hiddenBy(card)}
            picked={card.id === picked}
            drop={spot}
            hint={hint}
            actions={actions}
          />
        ))}
      </div>
      {cards.length === 0 && (
        <p className="se-note hb-empty">Home shows no cards. Add one from Cards.</p>
      )}
      <p id={hint} className="se-note se-hint-keys">
        Drag a card to move it. Arrow keys move the picked card, Shift and arrows change its width,
        and Delete removes it.
      </p>
      <p className="se-note se-hint-touch">Touch and hold a card to drag it.</p>
    </div>
  );
};
