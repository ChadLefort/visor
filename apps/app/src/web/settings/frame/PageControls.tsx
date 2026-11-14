import type { FrameCard, FrameLayout, FrameScreen } from '@visor/shared/frame';
import { FRAME_PAGES_MAX } from '@visor/shared/frame';
import { Button } from '@visor/ui/controls';
import { ChevronDown, GripVertical, Plus, Trash2 } from 'lucide-react';
import { type FC, useId } from 'react';
import {
  Button as AriaButton,
  GridList,
  GridListItem,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  useDragAndDrop,
} from 'react-aria-components';

import { addPage, moveToPage, orderPages, removePage } from './layout-editor';
import { ScreenThumb } from './ScreenThumb';

type PagesProps = {
  layout: FrameLayout;
  tab: FrameScreen;
  page: number;
  onPage: (page: number) => void;
  onLayout: (layout: FrameLayout, text: string) => void;
};

// Each page by its place, which is all a page is, and whether its tab centers it.
const items = (tab: FrameScreen) =>
  tab.pages.map((page, at) => ({ id: String(at), at, cards: page.cards, center: tab.center }));

type Item = ReturnType<typeof items>[number];

// One page: its grip, its thumbnail, its number and card count, and removing it.
const PageRow: FC<{ item: Item; only: boolean; onRemove: () => void }> = ({
  item,
  only,
  onRemove,
}) => (
  <GridListItem id={item.id} textValue={`Page ${item.at + 1}`} className="se-page-row">
    <AriaButton slot="drag" className="se-page-grip" aria-label={`Move page ${item.at + 1}`}>
      <GripVertical size={14} aria-hidden="true" />
    </AriaButton>
    <span className="se-page-thumb">
      <ScreenThumb cards={item.cards} header kind="tab" center={item.center} />
    </span>
    <span className="se-page-name">
      Page {item.at + 1}
      <small>
        {item.cards.length} {item.cards.length === 1 ? 'card' : 'cards'}
      </small>
    </span>
    <AriaButton
      className="se-icon se-page-remove"
      aria-label={`Remove page ${item.at + 1}`}
      isDisabled={only}
      onPress={onRemove}
    >
      <Trash2 size={16} aria-hidden="true" />
    </AriaButton>
  </GridListItem>
);

/**
 * A tab's pages: each shown, dragged or moved with the keyboard into a new order, and removed
 * (never the last), with Add a page up to five.
 */
export const TabPages: FC<PagesProps> = ({ layout, tab, page, onPage, onLayout }) => {
  const label = useId();

  const { dragAndDropHooks } = useDragAndDrop({
    getItems: (keys) => [...keys].map((key) => ({ 'text/plain': String(key) })),
    getAllowedDropOperations: () => ['move'],
    onReorder: ({ keys, target }) => {
      const moved = [...keys].map(Number);
      const rest = tab.pages.map((_, at) => at).filter((at) => !moved.includes(at));
      const to = rest.indexOf(Number(target.key)) + (target.dropPosition === 'after' ? 1 : 0);
      const order = [...rest.slice(0, to), ...moved, ...rest.slice(to)];

      onLayout(orderPages(layout, tab.id, order), `Reordered ${tab.title}'s pages.`);
      onPage(order.indexOf(page));
    },
  });

  return (
    <div className="se-stack">
      <span className="se-label" id={label}>
        Pages
      </span>
      <GridList
        className="se-page-list"
        aria-labelledby={label}
        items={items(tab)}
        selectionMode="single"
        disallowEmptySelection
        selectedKeys={[String(page)]}
        onSelectionChange={(keys) => {
          const [key] = keys === 'all' ? [] : [...keys];

          if (key !== undefined) onPage(Number(key));
        }}
        dragAndDropHooks={dragAndDropHooks}
        dependencies={[tab.pages.length]}
      >
        {(item) => (
          <PageRow
            item={item}
            only={tab.pages.length <= 1}
            onRemove={() => {
              onLayout(
                removePage(layout, tab.id, item.at),
                `Removed page ${item.at + 1} from ${tab.title}.`,
              );
              onPage(Math.max(0, Math.min(page, tab.pages.length - 2)));
            }}
          />
        )}
      </GridList>
      <Button
        className="button button-quiet se-add-page"
        isDisabled={tab.pages.length >= FRAME_PAGES_MAX}
        onPress={() => {
          onLayout(addPage(layout, tab.id), `Added page ${tab.pages.length + 1} to ${tab.title}.`);
          onPage(tab.pages.length);
        }}
      >
        <Plus size={16} aria-hidden="true" />
        Add a page
      </Button>
    </div>
  );
};

type MoveProps = {
  layout: FrameLayout;
  tab: FrameScreen;
  card: FrameCard;
  page: number;
  name: string;
  onPage: (page: number) => void;
  onLayout: (layout: FrameLayout, text: string) => void;
};

/** Move to page: another page of the tab, at its first free spot; full pages can't take it. */
export const MoveToPage: FC<MoveProps> = ({ layout, tab, card, page, name, onPage, onLayout }) => {
  const choices = tab.pages.map((_, at) => ({
    id: String(at),
    label: `Page ${at + 1}`,
    moved: at === page ? layout : moveToPage(layout, tab.id, card, page, at),
  }));

  return (
    <Select
      className="field"
      selectedKey={String(page)}
      disabledKeys={choices.filter((choice) => !choice.moved).map((choice) => choice.id)}
      onSelectionChange={(key) => {
        const choice = choices.find((item) => item.id === key);

        if (!choice?.moved || Number(key) === page) return;

        onLayout(choice.moved, `Moved ${name} to page ${Number(key) + 1}.`);
        onPage(Number(key));
      }}
    >
      <Label className="se-label">Move to page</Label>
      <AriaButton className="select-trigger">
        <SelectValue />
        <ChevronDown size={14} aria-hidden="true" />
      </AriaButton>
      <Popover className="popover">
        <ListBox items={choices}>
          {(choice) => <ListBoxItem id={choice.id}>{choice.label}</ListBoxItem>}
        </ListBox>
      </Popover>
    </Select>
  );
};
