import { Plus } from 'lucide-react';
import type { FC } from 'react';
import { GridList, GridListHeader, GridListItem, GridListSection } from 'react-aria-components';

import type { LinkedItem, LinkedItems } from './linked-items';
import { RemoveLink, RowWords } from './LinkedRows';
import { useItemMenu } from './useItemMenu';

const LINK = 'Link something…';

type MenuRowProps = { id: string; item: LinkedItem; onLeave: () => void };

const MenuRow: FC<MenuRowProps> = ({ id, item, onLeave }) => {
  const { title, detail, statusLabel, go } = item;
  const menu = useItemMenu(item);

  const act = () => {
    onLeave();
    go?.();
  };

  return (
    <GridListItem
      id={id}
      className="linked-row"
      textValue={[title, detail, statusLabel].filter(Boolean).join(', ')}
      onAction={go && act}
      {...menu}
    >
      <span className="linked-row-open">
        <RowWords item={item} />
      </span>
      <RemoveLink item={item} />
    </GridListItem>
  );
};

type LinkedMenuProps = Pick<LinkedItems, 'menu' | 'picker'> & {
  onLeave: () => void;
  onPick: () => void;
};

export const LinkedMenu: FC<LinkedMenuProps> = ({ menu, picker, onLeave, onPick }) => (
  <GridList className="linked-menu" aria-label="Linked" autoFocus="first">
    {menu.map(({ title, items }) => (
      <GridListSection key={title} id={title} className="linked-group">
        <GridListHeader className="linked-group-title">{title}</GridListHeader>
        {items.map((item) => (
          <MenuRow key={item.id} id={item.id} item={item} onLeave={onLeave} />
        ))}
      </GridListSection>
    ))}
    {picker && (
      <GridListItem id="link" className="linked-row linked-more" textValue={LINK} onAction={onPick}>
        <span className="linked-row-open">
          <span className="linked-row-icon">
            <Plus size={16} aria-hidden="true" />
          </span>
          {LINK}
        </span>
      </GridListItem>
    )}
  </GridList>
);
