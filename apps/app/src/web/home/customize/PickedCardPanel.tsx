import { type HomeCard, type HomeCardWidth, homeCardWidth } from '@visor/shared/home-cards';
import { viewById, type ViewId } from '@visor/shared/views';
import { Button } from '@visor/ui/controls';
import { Trash2 } from 'lucide-react';
import { type FC, useId } from 'react';

import { HOME_CARD_INFO } from '@/web/home/home-card-kinds';
import { Segmented } from '@/web/settings/frame/Segmented';

const WIDTHS = [
  { id: '1', label: 'One column' },
  { id: '2', label: 'Two' },
  { id: '3', label: 'Full width' },
] as const;

const WIDTH_OF = { '1': 1, '2': 2, '3': 3 } as const satisfies Record<string, HomeCardWidth>;
const ID_OF = { 1: '1', 2: '2', 3: '3' } as const satisfies Record<HomeCardWidth, string>;

type PickedCardPanelProps = {
  card: HomeCard | undefined;
  hidden: ViewId | undefined;
  onWidth: (card: HomeCard, width: HomeCardWidth) => void;
  onRemove: (card: HomeCard) => void;
};

/** The picked card's width and removing it, or what picking one does. */
export const PickedCardPanel: FC<PickedCardPanelProps> = ({ card, hidden, onWidth, onRemove }) => {
  const title = useId();

  if (!card)
    return (
      <aside className="se-panel se-picked" aria-label="Picked card">
        <p className="se-note">Pick a card on Home to change its width or remove it.</p>
      </aside>
    );

  const { title: name } = HOME_CARD_INFO[card.kind];

  return (
    <aside className="se-panel se-picked" aria-labelledby={title}>
      <h2 id={title}>{name}</h2>
      <Segmented
        label="Width"
        options={WIDTHS}
        value={ID_OF[homeCardWidth(card)]}
        onChange={(id) => onWidth(card, WIDTH_OF[id])}
        disabled={false}
      />
      <p className="se-note">A phone shows every card full width, in this order.</p>
      {hidden && (
        <p className="se-note">
          Hidden while {viewById(hidden).title} is off. Turn it on under Settings, Sidebar.
        </p>
      )}
      <Button className="button button-quiet se-remove" onPress={() => onRemove(card)}>
        <Trash2 size={16} aria-hidden="true" />
        Remove from Home
      </Button>
    </aside>
  );
};
