import {
  FRAME_IDLE_KINDS,
  type FrameCard,
  type FrameCardKind,
  type FrameEntityCatalog,
  type FrameEntityOption,
} from '@visor/shared/frame';
import { Input } from '@visor/ui/controls';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';
import { type FC, useState } from 'react';
import {
  Button,
  GridList,
  GridListItem,
  Header,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  Popover,
  SearchField,
  Select,
  SelectValue,
  useDragAndDrop,
  useFilter,
} from 'react-aria-components';

import { Segmented } from '../Segmented';
import { CardIcon } from './CardIcon';
import { KINDS, stateText } from './kinds';
import { CARD_DRAG, NIGHT_SCREEN } from './layout-editor';

const LIBRARY: { kind: FrameCardKind; label: string; hint: string }[] = [
  { kind: 'needs', label: 'Needs you', hint: "What's waiting on you" },
  { kind: 'events', label: 'Events', hint: 'Today, then tomorrow' },
  { kind: 'todos', label: 'To-dos', hint: 'Open ones, soonest first' },
  { kind: 'working', label: 'Working', hint: 'Agents and next crons' },
  { kind: 'weather-now', label: 'Weather', hint: 'Now, next hours or days' },
  { kind: 'clock', label: 'Clock', hint: 'Time and date' },
  { kind: 'server', label: 'Server', hint: 'One of Beszel’s systems' },
  { kind: 'containers', label: 'Busiest containers', hint: 'Across every server' },
];

type PanelProps = {
  screen: string;
  title: string;
  cards: readonly FrameCard[];
  /** Every card on the screen's pages, which Devices marks as already there. */
  placed: readonly FrameCard[];
  idle: boolean;
  /** Whether Beszel reports systems, which the server cards show. */
  servers: boolean;
  catalog?: FrameEntityCatalog;
  /** Adds a card of a kind, or for an entity, in the first free spot. */
  onAdd: (add: { kind: FrameCardKind; entity?: string }) => void;
  onPick: (id: string) => void;
};

// Visor's own cards: drag one onto the frame, or press Enter to add it where there's room.
const SERVER_KINDS: readonly FrameCardKind[] = ['server', 'containers'];

const Cards: FC<PanelProps> = ({ idle, servers, onAdd }) => {
  const kinds: readonly string[] = FRAME_IDLE_KINDS;

  // The server cards only once Beszel reports systems.
  const items = LIBRARY.filter(
    ({ kind }) => (!idle || kinds.includes(kind)) && (servers || !SERVER_KINDS.includes(kind)),
  );

  const { dragAndDropHooks } = useDragAndDrop({
    getItems: (keys) =>
      [...keys].map((key) => ({ [CARD_DRAG]: String(key), 'text/plain': String(key) })),
    getAllowedDropOperations: () => ['copy'],
  });

  return (
    <>
      <GridList
        className="se-kinds"
        aria-label="Cards to add"
        items={items}
        onAction={(key) => {
          const item = items.find(({ kind }) => kind === key);

          if (item) onAdd({ kind: item.kind });
        }}
        dragAndDropHooks={dragAndDropHooks}
      >
        {(item) => (
          <GridListItem id={item.kind} textValue={item.label} className="se-kind">
            <span className="se-kind-icon">
              <CardIcon card={{ kind: item.kind }} size={16} />
            </span>
            <span>
              {item.label}
              <small>{item.hint}</small>
            </span>
          </GridListItem>
        )}
      </GridList>
      <p className="se-note se-foot se-hint-keys">
        Drag one onto the frame, or press Enter to put it in the first free spot.
      </p>
      <p className="se-note se-foot se-hint-touch">Tap one to put it in the first free spot.</p>
    </>
  );
};

type Choice = { id: string; name: string };

const Menu: FC<{
  label: string;
  any: string;
  value: string;
  choices: Choice[];
  onChange: (id: string) => void;
}> = ({ label, any, value, choices, onChange }) => (
  <Select
    className="field se-menu"
    aria-label={label}
    selectedKey={value}
    onSelectionChange={(key) => onChange(String(key))}
  >
    <Button className="select-trigger">
      <SelectValue />
      <ChevronDown size={14} aria-hidden="true" />
    </Button>
    <Popover className="popover">
      <ListBox items={[{ id: '', name: any }, ...choices]}>
        {(choice) => <ListBoxItem id={choice.id}>{choice.name}</ListBoxItem>}
      </ListBox>
    </Popover>
  </Select>
);

type Group = { id: string; name: string; options: FrameEntityOption[] };

// "On <tab>" first, then each room, then devices in no room.
const groupsOf = (
  options: FrameEntityOption[],
  placed: Set<string>,
  title: string,
  catalog?: FrameEntityCatalog,
): Group[] => {
  const rooms = (catalog?.areas ?? []).map((area) => ({
    id: area.id,
    name: area.name,
    options: options.filter((option) => !placed.has(option.id) && option.area === area.id),
  }));

  const known = new Set(rooms.map((room) => room.id));

  return [
    {
      id: 'placed',
      name: `On ${title}`,
      options: options.filter((option) => placed.has(option.id)),
    },
    ...rooms,
    {
      id: 'none',
      name: 'No room',
      options: options.filter((option) => !placed.has(option.id) && !known.has(option.area ?? '')),
    },
  ].filter((group) => group.options.length > 0);
};

const DeviceSearch: FC<{ query: string; onChange: (query: string) => void }> = ({
  query,
  onChange,
}) => (
  <SearchField
    className="search-field search-field-inline se-search"
    aria-label="Search devices"
    value={query}
    onChange={onChange}
  >
    <Search size={15} aria-hidden="true" />
    <Input noPasswordManager placeholder="Search devices" />
    <Button slot="clear" className="icon-button" aria-label="Clear search">
      <X size={14} aria-hidden="true" />
    </Button>
  </SearchField>
);

// A device to add, or one on the tab already to pick.
const DeviceRow: FC<{ option: FrameEntityOption; placed: boolean }> = ({ option, placed }) => (
  <ListBoxItem
    id={option.id}
    textValue={option.shortName ?? option.name}
    className="se-kind se-device"
  >
    <span className="se-kind-icon">
      <CardIcon
        card={{ kind: option.kind === 'camera' ? 'camera' : 'entity' }}
        kind={option.kind}
        size={16}
      />
    </span>
    <span className="se-device-text" title={option.name}>
      {option.shortName ?? option.name}
      <small>
        {option.kind === 'camera' ? 'Camera' : (stateText(option) ?? KINDS[option.kind].label)}
      </small>
    </span>
    {placed ? (
      <Check size={16} className="se-placed" aria-label="On this tab" />
    ) : (
      <Plus size={16} aria-label="Add" />
    )}
  </ListBoxItem>
);

// Home Assistant's devices and cameras: a search, a room and a kind, then each one to add or pick.
const Devices: FC<PanelProps> = ({ title, placed: onTab, catalog, onAdd, onPick }) => {
  const [query, setQuery] = useState('');
  const [room, setRoom] = useState('');
  const [kind, setKind] = useState('');
  const { contains } = useFilter({ sensitivity: 'base' });

  const placed = new Map(
    onTab.flatMap((card) => (card.entity ? [[card.entity, card.id] as const] : [])),
  );

  const options = (catalog?.entities ?? []).filter(
    (option) =>
      (!room || option.area === room) &&
      (!kind || option.kind === kind) &&
      (!query ||
        [option.name, option.shortName ?? '', option.id].some((text) => contains(text, query))),
  );

  const kinds = [...new Set(catalog?.entities.map((option) => option.kind))].map((id) => ({
    id,
    name: KINDS[id].label,
  }));

  if (!catalog?.connected)
    return (
      <p className="se-note">Connect Home Assistant under Bot, Connectors to add its devices.</p>
    );

  return (
    <>
      <DeviceSearch query={query} onChange={setQuery} />
      <div className="se-menus">
        <Menu label="Room" any="Any room" value={room} choices={catalog.areas} onChange={setRoom} />
        <Menu label="Kind" any="Any kind" value={kind} choices={kinds} onChange={setKind} />
      </div>
      <ListBox
        className="se-devices"
        aria-label="Devices"
        onAction={(key) => {
          const id = String(key);
          const card = placed.get(id);

          if (card) return onPick(card);

          const option = catalog.entities.find((item) => item.id === id);

          if (option) onAdd({ kind: option.kind === 'camera' ? 'camera' : 'entity', entity: id });
        }}
        renderEmptyState={() => <p className="se-note">No devices match.</p>}
        data-vim-list
      >
        {groupsOf(options, new Set(placed.keys()), title, catalog).map((group) => (
          <ListBoxSection key={group.id} id={group.id}>
            <Header className="se-label se-group-name">{group.name}</Header>
            {group.options.map((option) => (
              <DeviceRow key={option.id} option={option} placed={placed.has(option.id)} />
            ))}
          </ListBoxSection>
        ))}
      </ListBox>
    </>
  );
};

const SOURCES = [
  { id: 'cards', label: 'Cards' },
  { id: 'devices', label: 'Devices' },
] as const;

/** What a screen can add: Visor's own cards, or on a tab, Home Assistant's devices. */
export const AddPanel: FC<PanelProps> = (props) => {
  const [source, setSource] = useState<'cards' | 'devices'>('cards');
  const shown = props.idle ? 'cards' : source;

  if (props.screen === NIGHT_SCREEN)
    return (
      <aside className="se-panel se-add-panel" aria-label="Night">
        <p className="se-note">Nothing goes on the night screen.</p>
      </aside>
    );

  return (
    <aside className="se-panel se-add-panel" aria-label={`Add to ${props.title}`}>
      {!props.idle && (
        <Segmented
          inline
          label="Add"
          options={SOURCES}
          value={source}
          onChange={setSource}
          disabled={false}
        />
      )}
      {shown === 'cards' ? <Cards {...props} /> : <Devices {...props} />}
    </aside>
  );
};
