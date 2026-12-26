import { railGroups, VIEWS } from '@visor/shared/navigation/views';
import { Input } from '@visor/ui/controls/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { SquarePen, SquareTerminal } from 'lucide-react';
import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  Autocomplete,
  Collection,
  Header,
  Keyboard,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  Text,
  TextField,
  useFilter,
} from 'react-aria-components';

import { usePaletteSections } from '~/web/commands/usePaletteSections';
import type { Entry } from '~/web/commands/useSearchSections';
import { useViews } from '~/web/views/useViews';
import { VIEW_ICONS } from '~/web/views/view-icons';

import { cancel, fill, openTerminal, picked } from '../stage/actions';
import { usePaneWindow } from '../window/pane-window';

import '~/web/commands/assets/command-palette.css';
import './assets/pane-picker.css';

const TILE_KEYS = '1234567890';

const useTiles = (pane: string): Entry[] => {
  const { order, shown } = useViews();

  const views = railGroups(order, shown, VIEWS)
    .flat()
    .filter(({ id }) => id !== 'chat');

  return [
    {
      id: 'tile-chat',
      label: 'New chat',
      icon: SquarePen,
      run: () => void fill(pane, { href: '/chat' }),
    },
    {
      id: 'tile-terminal',
      label: 'Terminal',
      icon: SquareTerminal,
      run: () => void openTerminal(pane),
    },
    ...views.map(({ id, title, path }) => ({
      id: `tile-${id}`,
      label: title,
      icon: VIEW_ICONS[id],
      run: () => void fill(pane, { href: path }),
    })),
  ];
};

// oxlint-disable-next-line visor/comments -- the palette's entries navigate the page pane, which hands the page to this one
const useListed = (pane: string, query: string) => {
  const tiles = useTiles(pane);
  const { contains } = useFilter({ sensitivity: 'base' });
  const typed = query.trim();

  const found = usePaletteSections('all', query)
    .sections.filter(({ id, category }) => (typed ? category !== 'actions' : id === 'chats'))
    .map((section) => ({
      ...section,
      entries: section.entries.map((entry) => ({
        ...entry,
        run: () => {
          entry.run();
          picked(pane);
        },
      })),
    }));

  const sections = [{ id: 'tiles', title: 'Places', entries: tiles }, ...found]
    .map((section) => ({
      ...section,
      entries: section.entries.filter(
        (entry: Entry) => entry.found || contains(`${entry.label} ${entry.detail ?? ''}`, typed),
      ),
    }))
    .filter((section) => section.entries.length > 0);

  return { tiles, sections };
};

const PickerRow = ({ entry, number }: { entry: Entry; number?: string }) => {
  const Icon = entry.icon;

  return (
    <ListBoxItem id={entry.id} textValue={entry.label}>
      <Icon size={16} aria-hidden="true" />
      <Text slot="label">{entry.label}</Text>
      {entry.detail && <Text slot="description">{entry.detail}</Text>}
      {number && <Keyboard>{number}</Keyboard>}
    </ListBoxItem>
  );
};

type PickerListProps = {
  sections: ReturnType<typeof useListed>['sections'];
  // oxlint-disable-next-line visor/comments -- the number keys pick these, and only while nothing is typed
  numbered: readonly Entry[];
};

const PickerList = ({ sections, numbered }: PickerListProps) => (
  <ListBox
    className="command-palette-list"
    aria-label="Pane contents"
    items={sections}
    onAction={(key) => {
      sections
        .flatMap((section) => section.entries)
        .find((entry) => entry.id === key)
        ?.run();
    }}
    renderEmptyState={() => <p className="pane-picker-reason">No matches.</p>}
  >
    {(section) => (
      <ListBoxSection
        id={section.id}
        className={
          section.id === 'tiles'
            ? 'command-palette-section pane-picker-tiles'
            : 'command-palette-section'
        }
        aria-label={section.title}
      >
        {section.id !== 'tiles' && <Header>{section.title}</Header>}
        <Collection items={section.entries} dependencies={[numbered.length]}>
          {(entry) => (
            <PickerRow
              entry={entry}
              number={TILE_KEYS[numbered.findIndex((tile) => tile.id === entry.id)]}
            />
          )}
        </Collection>
      </ListBoxSection>
    )}
  </ListBox>
);

export const PanePicker = ({ id }: { id: string }) => {
  const [query, setQuery] = useState('');
  const focused = usePaneWindow(({ split }) => split?.layout.focused === id);
  const over = usePaneWindow(({ split }) => split?.picking === id);

  const reason = usePaneWindow(({ split }) => {
    const content = split?.contents[id];

    return content?.kind === 'empty' ? content.reason : undefined;
  });

  const { tiles, sections } = useListed(id, query);
  const numbered = query === '' ? tiles.slice(0, TILE_KEYS.length) : [];

  const keys = (event: KeyboardEvent) => {
    const plain = !event.metaKey && !event.ctrlKey && !event.altKey;
    const tile = plain ? numbered[TILE_KEYS.split('').indexOf(event.key)] : undefined;

    if (event.key !== 'Escape' && !tile) return;

    event.preventDefault();
    event.stopPropagation();

    if (tile) tile.run();
    else if (query) setQuery('');
    else cancel(id);
  };

  return (
    <div
      className="pane-picker"
      data-over={over || undefined}
      {...{ [VIM.pane]: true }}
      onKeyDownCapture={keys}
    >
      {reason && (
        <p className="pane-picker-reason" role="status">
          {reason}
        </p>
      )}
      <Autocomplete inputValue={query} onInputChange={setQuery}>
        <TextField
          className="pane-picker-search field-ring"
          aria-label="What goes in this pane?"
          autoFocus={focused}
        >
          <Input
            {...{ [VIM.paneFocus]: true }}
            data-autofocus
            noPasswordManager
            placeholder="What goes in this pane?"
          />
        </TextField>
        <PickerList sections={sections} numbered={numbered} />
      </Autocomplete>
    </div>
  );
};
