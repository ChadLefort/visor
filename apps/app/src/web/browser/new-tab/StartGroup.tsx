import type { NewTabCard, NewTabGroup, NewTabItem } from '@visor/shared/browser/new-tab';
import { isFavorite } from '@visor/shared/browser/new-tab-choices';
import { IconButton, ToggleIconButton, Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Star, X } from 'lucide-react';
import { useId } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { PageIcon } from './PageIcon';
import { useFavorites } from './use-new-tab-choices';
import { usePageMenu } from './use-page-menu';
import { sectionInfo } from './words';

type Open = (url: string) => void;

type ItemProps = { item: NewTabItem; onOpen: Open };

const Tile: FC<ItemProps & { customizing: boolean }> = ({ item, customizing, onOpen }) => {
  const { url, title, address, icon } = item;
  const { toggle } = useFavorites();
  const menu = usePageMenu(item);

  return (
    <li className="new-tab-tile" {...menu}>
      <TooltipTrigger>
        <Button onPress={() => onOpen(url)} {...{ [VIM.item]: true }}>
          <span className="new-tab-face">
            <PageIcon title={title} icon={icon} size={28} />
          </span>
          <span className="new-tab-name">{title}</span>
        </Button>
        <Tooltip placement="bottom">{address}</Tooltip>
      </TooltipTrigger>
      {customizing && (
        <IconButton
          className="new-tab-remove"
          label={`Remove ${title} from Favorites`}
          onPress={() => toggle(item)}
        >
          <X size={12} aria-hidden="true" />
        </IconButton>
      )}
    </li>
  );
};

const cardName = ({ key, title }: NewTabCard) => [key, title].filter(Boolean).join(', ');

const Service: FC<ItemProps & { card: NewTabCard }> = ({ item, card, onOpen }) => {
  const place = card.key || card.title;
  const title = place === item.title ? place : `${place} ${item.title}`;
  const menu = usePageMenu({ ...item, title });

  return (
    <li {...menu}>
      <TooltipTrigger>
        <Button className="button" onPress={() => onOpen(item.url)} {...{ [VIM.item]: true }}>
          {item.title}
        </Button>
        <Tooltip placement="bottom">{item.address}</Tooltip>
      </TooltipTrigger>
    </li>
  );
};

type CardProps = { card: NewTabCard; onOpen: Open };

const Card: FC<CardProps> = ({ card, onOpen }) => (
  <li className="new-tab-card" aria-label={cardName(card)}>
    {card.key && <span className="new-tab-key">{card.key}</span>}
    {card.title && <h3>{card.title}</h3>}
    <ul aria-label={`${cardName(card)} servers`}>
      {card.items.map((item) => (
        <Service key={item.url} item={item} card={card} onOpen={onOpen} />
      ))}
    </ul>
  </li>
);

const Row: FC<ItemProps> = ({ item, onOpen }) => {
  const { url, title, address, icon } = item;
  const { favorites, toggle } = useFavorites();
  const menu = usePageMenu(item);
  const pinned = isFavorite(favorites, url);

  return (
    <li className="new-tab-row" {...menu}>
      <Button onPress={() => onOpen(url)} {...{ [VIM.item]: true }}>
        <span className="new-tab-face">
          <PageIcon title={title} icon={icon} size={20} />
        </span>
        <span className="new-tab-text">
          <span className="new-tab-name">{title}</span>
          <span className="new-tab-address">{address}</span>
        </span>
      </Button>
      <ToggleIconButton
        className="new-tab-star"
        label={pinned ? `Remove ${title} from Favorites` : `Add ${title} to Favorites`}
        isSelected={pinned}
        onChange={() => toggle(item)}
      >
        <Star size={16} aria-hidden="true" />
      </ToggleIconButton>
    </li>
  );
};

type StartGroupProps = { group: NewTabGroup; customizing: boolean; onOpen: Open };

const GroupItems: FC<StartGroupProps> = ({ group, customizing, onOpen }) => {
  switch (group.id) {
    case 'favorites':
      return (
        <ul className="new-tab-tiles">
          {group.items.map((item) => (
            <Tile key={item.url} item={item} customizing={customizing} onOpen={onOpen} />
          ))}
        </ul>
      );
    case 'proxied':
      return (
        <ul className="new-tab-cards">
          {group.cards.map((card) => (
            <Card key={card.id} card={card} onOpen={onOpen} />
          ))}
        </ul>
      );
    case 'localhost':
    case 'recent':
      return (
        <ul className="new-tab-rows">
          {group.items.map((item) => (
            <Row key={item.url} item={item} onOpen={onOpen} />
          ))}
        </ul>
      );
  }
};

export const StartGroup: FC<StartGroupProps> = (props) => {
  const { group, onOpen } = props;
  const { dashboard } = group;
  const heading = useId();

  return (
    <section className="new-tab-group" aria-labelledby={heading} {...{ [VIM.pane]: true }}>
      <header>
        <h2 id={heading}>{sectionInfo(group.id).name}</h2>
        {dashboard && (
          <Button
            className="new-tab-dashboard"
            onPress={() => onOpen(dashboard)}
            {...{ [VIM.item]: true }}
          >
            Proxy dashboard
          </Button>
        )}
      </header>
      <GroupItems {...props} />
    </section>
  );
};
