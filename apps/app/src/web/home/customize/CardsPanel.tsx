import { HOME_CARD_KINDS, type HomeCard, type HomeCardKind } from '@visor/shared/home-cards';
import { Check, Plus } from 'lucide-react';
import type { FC } from 'react';
import { GridList, GridListItem, useDragAndDrop } from 'react-aria-components';

import { HOME_CARD_INFO } from '@/web/home/home-card-kinds';

import { HOME_CARD_DRAG } from './home-edit';

type CardsPanelProps = {
  cards: readonly HomeCard[];
  /** Adds a card of a kind at the end of Home. */
  onAdd: (kind: HomeCardKind) => void;
  onPick: (id: string) => void;
};

const KINDS = HOME_CARD_KINDS.map((kind) => ({ kind, ...HOME_CARD_INFO[kind] }));

/** Every card Home can show: one already there is checked and picks its card; any other adds it. */
export const CardsPanel: FC<CardsPanelProps> = ({ cards, onAdd, onPick }) => {
  const placed = new Map(cards.map((card) => [card.kind, card.id]));

  const { dragAndDropHooks } = useDragAndDrop({
    getItems: (keys) =>
      [...keys].map((key) => ({ [HOME_CARD_DRAG]: String(key), 'text/plain': String(key) })),
    getAllowedDropOperations: () => ['copy'],
  });

  return (
    <aside className="se-panel se-add-panel" aria-label="Cards">
      <h2 className="hb-heading">Cards</h2>
      <GridList
        className="se-kinds"
        aria-label="Cards to add"
        items={KINDS}
        onAction={(key) => {
          const kind = KINDS.find((item) => item.kind === key)?.kind;
          const id = kind && placed.get(kind);

          if (id) onPick(id);
          else if (kind) onAdd(kind);
        }}
        dragAndDropHooks={dragAndDropHooks}
      >
        {({ kind, title, hint, icon: Icon }) => (
          <GridListItem id={kind} textValue={title} className="se-kind se-device">
            <span className="se-kind-icon">
              <Icon size={16} aria-hidden="true" />
            </span>
            <span className="se-device-text">
              {title}
              <small>{hint}</small>
            </span>
            {placed.has(kind) ? (
              <Check size={16} className="se-placed" aria-label="On Home" />
            ) : (
              <Plus size={16} aria-label="Add" />
            )}
          </GridListItem>
        )}
      </GridList>
      <p className="se-note se-foot se-hint-keys">
        Drag one onto Home, or press Enter to add it at the end.
      </p>
      <p className="se-note se-foot se-hint-touch">Tap one to add it at the end.</p>
    </aside>
  );
};
