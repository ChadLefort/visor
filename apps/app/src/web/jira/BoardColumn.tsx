import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ArrowRight, GripVertical, MoreHorizontal } from 'lucide-react';
import type { FC, Key, ReactNode } from 'react';
import {
  Button,
  GridList,
  GridListItem,
  Menu,
  MenuItem,
  MenuTrigger,
  Text,
} from 'react-aria-components';
import type { DragAndDropHooks } from 'react-aria-components';

import '~/web/runs/assets/toolbar.css';

import './assets/board.css';

export const BoardColumns: FC<{ children: ReactNode }> = ({ children }) => (
  <div className="board-columns jira-board" {...{ [VIM.columns]: true }}>
    {children}
  </div>
);

type BoardColumnProps = {
  label: string;
  heading: ReactNode;
  count: number;
  children: ReactNode;
};

export const BoardColumn: FC<BoardColumnProps> = ({ label, heading, count, children }) => (
  <section className="board-column" aria-label={label}>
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
  dependencies: readonly unknown[];
  children: (card: Card) => ReactNode;
};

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
  name: string;
  pending: boolean;
  moves: { id: string; label: string }[];
  onMove: (id: Key) => void;
  onOpenChange?: (open: boolean) => void;
  empty?: string;
};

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
      <ResponsivePopover title={`Move ${name}`} className="run-actions-popover">
        <Menu
          aria-label={`Move ${name}`}
          className="run-actions-menu"
          onAction={onMove}
          renderEmptyState={empty ? () => <p className="board-empty">{empty}</p> : undefined}
        >
          {moves.map((move) => (
            <MenuItem id={move.id} key={move.id} textValue={move.label}>
              <ArrowRight size={16} aria-hidden="true" />
              <Text slot="label">{move.label}</Text>
            </MenuItem>
          ))}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  </div>
);
