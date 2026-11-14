import { JIRA_MAPPINGS, type JiraMapping } from '@visor/shared/jira-panel';
import { Button, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Check, GripVertical, MoreHorizontal } from 'lucide-react';
import { type FC, type KeyboardEvent, type ReactNode, useId } from 'react';
import {
  DropIndicator,
  type DropItem,
  GridList,
  GridListItem,
  isTextDropItem,
  Menu,
  MenuItem,
  MenuTrigger,
  useDragAndDrop,
} from 'react-aria-components';

import { StatusMark } from '@/web/shared/StatusMark';

import type { MappingCard } from './mapping-lanes';
import { STAGE_COPY } from './stage-copy';

const STATUS_TYPE = 'application/x-visor-jira-status';

const isMapping = (key: unknown): key is JiraMapping =>
  JIRA_MAPPINGS.some((place) => place === key);

/** A place's mark: its stage's dot, or a hollow one for Ignored. */
export const PlaceMark: FC<{ place: JiraMapping }> = ({ place }) =>
  place === 'ignore' ? (
    <span className="status-label-dot jira-ignored-dot" aria-hidden="true" />
  ) : (
    <StatusMark stage={place} />
  );

export const OptionalTag: FC = () => <span className="jira-optional">Optional</span>;

type MoveMenuProps = {
  card: MappingCard;
  disabled: boolean;
  onMove: (place: JiraMapping) => void;
  /** The trigger's look: the "…" button on a wide screen, the whole card on a phone. */
  className: string;
  /** Names an icon-only trigger on hover. */
  tooltip?: string;
  children: ReactNode;
};

// Every place a status can go, with the one it's in checked. On a phone it's a sheet.
const MoveMenu: FC<MoveMenuProps> = ({ card, disabled, onMove, className, tooltip, children }) => {
  const trigger = (
    <Button className={className} aria-label={`Move ${card.name}`} isDisabled={disabled}>
      {children}
    </Button>
  );

  return (
    <MenuTrigger>
      {tooltip ? (
        <TooltipTrigger>
          {trigger}
          <Tooltip>{tooltip}</Tooltip>
        </TooltipTrigger>
      ) : (
        trigger
      )}
      <ResponsivePopover title={`Move ${card.name}`} className="popover jira-move-popover">
        <Menu
          aria-label={`Move ${card.name}`}
          className="jira-move-menu"
          selectionMode="single"
          selectedKeys={card.place ? [card.place] : []}
          onAction={(key) => {
            if (isMapping(key)) onMove(key);
          }}
        >
          {JIRA_MAPPINGS.map((place) => (
            <MenuItem
              key={place}
              id={place}
              textValue={place === 'ignore' ? 'Ignore' : STAGE_COPY[place].name}
              data-stage={place}
            >
              {({ isSelected }) => (
                <>
                  <span className="jira-move-option">
                    <span className="jira-move-name">
                      <PlaceMark place={place} />
                      {place === 'ignore' ? 'Ignore' : STAGE_COPY[place].name}
                      {STAGE_COPY[place].optional && <OptionalTag />}
                    </span>
                    <span className="jira-move-meaning">{STAGE_COPY[place].meaning}</span>
                  </span>
                  <span className="menu-option-check" aria-hidden="true">
                    {isSelected && <Check size={16} />}
                  </span>
                </>
              )}
            </MenuItem>
          ))}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};

const CardText: FC<{ card: MappingCard; unsure: boolean }> = ({ card, unsure }) => (
  <span className="jira-status-text">
    <span className="jira-status-name">{card.name}</span>
    {card.column && <span className="jira-status-column">{card.column}</span>}
    {unsure && <span className="jira-status-unsure">not sure</span>}
  </span>
);

type StatusCardProps = {
  card: MappingCard;
  unsure: boolean;
  phone: boolean;
  disabled: boolean;
  /** `fromMenu` when the menu that moved it goes with its old card, so focus follows the card. */
  onMove: (id: string, place: JiraMapping, fromMenu?: boolean) => void;
};

// A wide screen drags the card, or moves it from its "…" menu; on a phone the card opens the sheet.
const StatusCard: FC<StatusCardProps> = ({ card, unsure, phone, disabled, onMove }) => (
  <GridListItem
    id={card.id}
    textValue={card.name}
    className="jira-status-card"
    data-stage={card.place ?? 'unmapped'}
    data-status={card.id}
  >
    {phone ? (
      <MoveMenu
        card={card}
        disabled={disabled}
        onMove={(place) => onMove(card.id, place, true)}
        className="jira-status-body"
      >
        <CardText card={card} unsure={unsure} />
      </MoveMenu>
    ) : (
      <>
        <Button slot="drag" className="jira-status-body" isDisabled={disabled}>
          <GripVertical size={14} aria-hidden="true" className="jira-status-grip" />
          <CardText card={card} unsure={unsure} />
        </Button>
        <MoveMenu
          card={card}
          disabled={disabled}
          onMove={(place) => onMove(card.id, place, true)}
          className="jira-status-more"
          tooltip="Move to"
        >
          <MoreHorizontal size={16} aria-hidden="true" />
        </MoveMenu>
      </>
    )}
  </GridListItem>
);

type StatusListProps = {
  label: string;
  /** Where a status dropped here goes; none for the Not mapped tray, which only gives them up. */
  place?: JiraMapping;
  cards: MappingCard[];
  unsure: readonly string[];
  phone: boolean;
  disabled: boolean;
  empty?: ReactNode;
  /** `fromMenu` when the menu that moved it goes with its old card, so focus follows the card. */
  onMove: (id: string, place: JiraMapping, fromMenu?: boolean) => void;
};

const useStatusDrop = ({ place, cards, disabled, onMove }: StatusListProps) => {
  // Drag data can come from anywhere, so only a single status id is read from it.
  const drop = async (items: DropItem[]) => {
    const [item] = items;

    if (!place || items.length !== 1 || !item || !isTextDropItem(item)) return;

    if (!item.types.has(STATUS_TYPE)) return;

    const id = await item.getText(STATUS_TYPE).catch(() => '');

    if (id) onMove(id, place);
  };

  const { dragAndDropHooks } = useDragAndDrop<MappingCard>({
    isDisabled: disabled,
    // React Aria's own list of the dragged items came back empty here, so the cards are read by key.
    getItems: (keys) =>
      cards.flatMap((card) =>
        keys.has(card.id) ? [{ [STATUS_TYPE]: card.id, 'text/plain': card.name }] : [],
      ),
    getAllowedDropOperations: () => ['move'],
    ...(place && {
      acceptedDragTypes: [STATUS_TYPE],
      getDropOperation: () => 'move' as const,
      onRootDrop: (event) => void drop(event.items),
      onInsert: (event) => void drop(event.items),
      renderDropIndicator: (target) => (
        <DropIndicator className="jira-drop-indicator" target={target} />
      ),
    }),
  });

  return dragAndDropHooks;
};

// React Aria starts a keyboard drag from a card's drag button, which pointer drags need left out
// of focus, so Enter on the focused card presses the button with the keyboard. It waits for the key
// to come up, as React Aria does, so the same press doesn't drop it straight away.
const pickUp = (event: KeyboardEvent<HTMLDivElement>) => {
  const row = event.target instanceof HTMLElement ? event.target : null;

  if (event.key !== 'Enter' || row?.getAttribute('role') !== 'row') return;

  event.preventDefault();
  event.stopPropagation();

  const button = row.querySelector<HTMLElement>('[slot="drag"]');

  if (event.type !== 'keyup' || !button) return;

  button.focus();

  for (const type of ['keydown', 'keyup'])
    button.dispatchEvent(new globalThis.KeyboardEvent(type, { key: 'Enter', bubbles: true }));
};

/** A lane's statuses: each drags to another lane, or moves from its "…" menu. */
const StatusList: FC<StatusListProps> = (props) => {
  const { label, cards, unsure, phone, disabled, empty, onMove } = props;
  const dragAndDropHooks = useStatusDrop(props);

  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- It only hears Enter on its cards, which keep their own roles.
    <div
      className="jira-status-keys"
      onKeyDownCapture={phone ? undefined : pickUp}
      onKeyUpCapture={phone ? undefined : pickUp}
    >
      <GridList
        // React Aria calls its drag hooks only when it has them, so a list that gains or loses
        // them as the window crosses the phone width is a new list.
        key={phone ? 'phone' : 'wide'}
        aria-label={label}
        className="jira-status-list"
        items={cards}
        selectionMode="none"
        dragAndDropHooks={phone ? undefined : dragAndDropHooks}
        renderEmptyState={() => empty}
        // A card reads these besides itself, so it redraws when one changes.
        dependencies={[unsure, phone, disabled, onMove]}
        {...{ [VIM.column]: true }}
      >
        {(card) => (
          <StatusCard
            card={card}
            unsure={unsure.includes(card.id)}
            phone={phone}
            disabled={disabled}
            onMove={onMove}
          />
        )}
      </GridList>
    </div>
  );
};

type LaneProps = Omit<StatusListProps, 'label' | 'empty' | 'place'> & {
  place: JiraMapping;
  /** Visor needs a status here and has none. */
  warn: boolean;
};

const emptyText = (place: JiraMapping, warn: boolean) => {
  if (warn) return 'Needs a status';

  return STAGE_COPY[place].optional ? 'Not used' : 'No status';
};

/** One of Visor's stages, with its meaning over the Jira statuses in it. */
export const MappingLane: FC<LaneProps> = ({ place, warn, ...list }) => {
  const heading = useId();
  const { name, meaning, optional } = STAGE_COPY[place];

  return (
    <section
      className="jira-map-lane"
      aria-labelledby={heading}
      data-stage={place}
      data-warn={warn || undefined}
      data-unused={(optional && !list.cards.length) || undefined}
    >
      <h3 className="jira-map-lane-head" id={heading}>
        <PlaceMark place={place} />
        <span className="jira-map-lane-name">{name}</span>
        {optional && <OptionalTag />}
      </h3>
      <p className="jira-map-lane-meaning">{meaning}</p>
      <StatusList
        {...list}
        label={name}
        place={place}
        empty={
          <p className="jira-map-lane-empty" data-warn={warn || undefined}>
            {emptyText(place, warn)}
          </p>
        }
      />
    </section>
  );
};

/** New statuses Visor hasn't placed, shown only while there are some. */
export const UnmappedTray: FC<Omit<StatusListProps, 'label' | 'empty' | 'place'>> = (list) => {
  const heading = useId();

  return (
    <section className="jira-tray" aria-labelledby={heading}>
      <h3 className="jira-tray-head">
        <span id={heading}>Not mapped</span>
        <span className="jira-tray-note">Shown, but Visor won't act</span>
      </h3>
      <StatusList {...list} label="Not mapped" />
    </section>
  );
};
