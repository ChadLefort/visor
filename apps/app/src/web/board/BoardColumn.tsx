import { Button, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { GripVertical, MoreHorizontal } from 'lucide-react';
import type { FC, Key, ReactNode, Ref } from 'react';
import {
  type DragAndDropHooks,
  GridList,
  GridListItem,
  Menu,
  MenuItem,
  MenuTrigger,
} from 'react-aria-components';

import '@/web/local-tasks/assets/board.css';

type BoardColumnsProps = { className?: string; ref?: Ref<HTMLDivElement>; children: ReactNode };

export const BoardColumns: FC<BoardColumnsProps> = ({ className, ref, children }) => (
  <div
    ref={ref}
    className={`board-columns${className ? ` ${className}` : ''}`}
    {...{ [VIM.columns]: true }}
  >
    {children}
  </div>
);

type BoardColumnProps = {
  label: string;
  /** The heading's content before its count, like a status dot and the column's name. */
  heading: ReactNode;
  count: number;
  className?: string;
  children: ReactNode;
};

/**
 * One of a board's columns. As a section with a heading each is a Vim pane, so Ctrl+H and Ctrl+L
 * move between them, and its lanes are data-vim-column lanes, so h and l move a card's row across.
 */
export const BoardColumn: FC<BoardColumnProps> = ({
  label,
  heading,
  count,
  className,
  children,
}) => (
  <section className={`board-column${className ? ` ${className}` : ''}`} aria-label={label}>
    <h2>
      {heading}
      <span className="subtle-count">{count}</span>
    </h2>
    {children}
  </section>
);

type BoardCardListProps<Card extends object> = {
  label: string;
  cards: Card[];
  idOf: (card: Card) => string;
  textOf: (card: Card) => string;
  dragAndDropHooks: DragAndDropHooks;
  empty: string;
  onOpen: (id: string) => void;
  /** What `children` reads besides the card, so a card redraws when it changes. */
  dependencies: readonly unknown[];
  children: (card: Card) => ReactNode;
};

/** A lane of cards: j and k step through them, Enter opens one and they drag between lanes. */
export const BoardCardList = <Card extends object>({
  label,
  cards,
  idOf,
  textOf,
  dragAndDropHooks,
  empty,
  onOpen,
  dependencies,
  children,
}: BoardCardListProps<Card>) => (
  <GridList
    aria-label={label}
    className="board-card-list"
    items={cards}
    selectionMode="none"
    dragAndDropHooks={dragAndDropHooks}
    onAction={(key) => onOpen(String(key))}
    renderEmptyState={() => <p className="board-empty">{empty}</p>}
    dependencies={dependencies}
    {...{ [VIM.column]: true }}
  >
    {(card) => (
      <GridListItem
        id={idOf(card)}
        textValue={textOf(card)}
        className="board-card-row"
        data-board-card={idOf(card)}
      >
        {children(card)}
      </GridListItem>
    )}
  </GridList>
);

type BoardMoveControlsProps = {
  /** What the card is called in the controls' labels, like its title or issue key. */
  name: string;
  pending: boolean;
  moves: { id: string; label: string; isDisabled?: boolean }[];
  onMove: (id: Key) => void;
  /** Called as the Move menu opens and closes, for moves read only once it's wanted. */
  onOpenChange?: (open: boolean) => void;
  /** What the Move menu says while it has no moves. */
  empty?: string;
};

// A card's drag handle and Move menu, which shows on hover or focus.
export const BoardMoveControls: FC<BoardMoveControlsProps> = ({
  name,
  pending,
  moves,
  onMove,
  onOpenChange,
  empty,
}) => (
  <div className="board-move-controls">
    <TooltipTrigger>
      <Button
        slot="drag"
        className="board-drag-handle"
        aria-label={`Drag ${name}`}
        isDisabled={pending}
      >
        <GripVertical size={18} />
      </Button>
      <Tooltip>Drag {name}</Tooltip>
    </TooltipTrigger>
    <MenuTrigger onOpenChange={onOpenChange}>
      <TooltipTrigger>
        <Button className="board-move-menu-button" aria-label={`Move ${name}`} isDisabled={pending}>
          <MoreHorizontal size={18} />
        </Button>
        <Tooltip>Move {name}</Tooltip>
      </TooltipTrigger>
      <ResponsivePopover title={`Move ${name}`} className="popover board-move-popover">
        <Menu
          aria-label={`Move ${name}`}
          className="board-move-menu"
          onAction={onMove}
          renderEmptyState={empty ? () => <p className="board-empty">{empty}</p> : undefined}
        >
          {moves.map((move) => (
            <MenuItem id={move.id} key={move.id} isDisabled={move.isDisabled}>
              {move.label}
            </MenuItem>
          ))}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  </div>
);
