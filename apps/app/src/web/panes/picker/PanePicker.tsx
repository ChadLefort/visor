import { newTabWalk } from '@visor/shared/browser/new-tab-walk';
import type { WalkStep } from '@visor/shared/browser/new-tab-walk';
import { railGroups, VIEWS } from '@visor/shared/navigation/views';
import { Input } from '@visor/ui/controls/controls';
import { matchesAction } from '@visor/ui/keys/keymap';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { pressMotion } from '@visor/ui/vim/keys';
import { Search, SquarePen, SquareTerminal } from 'lucide-react';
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

import { RexPrograms } from '../rex/RexPrograms';
import { RexThumbnail } from '../rex/RexThumbnail';
import { useRexSections } from '../rex/useRexSections';
import type { RexEntry } from '../rex/useRexSections';
import { cancel, fill, openTerminal, picked } from '../stage/actions';
import { useDetachedShells } from '../terminal/useDetachedShells';
import { usePaneWindow } from '../window/pane-window';
import { PickerBar } from './PickerBar';
import './assets/pane-picker.css';

const TILE_KEYS = '1234567890';

const RECENT_CHATS = 6;

const STEPS: Partial<Record<string, WalkStep>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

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

type PickerSection = { id: string; title: string; entries: RexEntry[] };

// oxlint-disable-next-line visor/comments -- the palette's entries navigate the page pane, which hands the page to this one
const useListed = (pane: string, query: string) => {
  const places = useTiles(pane);
  const tiles = query === '' ? places.slice(0, TILE_KEYS.length) : places;
  const { contains } = useFilter({ sensitivity: 'base' });
  const typed = query.trim();
  const rex = useRexSections(pane, typed);
  const detached = useDetachedShells(pane);

  const found = usePaletteSections(typed ? 'all' : 'chats', query)
    .sections.filter(({ category }) => category !== 'actions')
    .map((section) => ({
      ...section,
      title: typed ? section.title : 'Recent chats',
      entries: (typed ? section.entries : section.entries.slice(0, RECENT_CHATS)).map((entry) => ({
        ...entry,
        run: () => {
          entry.run();
          picked(pane);
        },
      })),
    }));

  const matching = (section: PickerSection) => ({
    ...section,
    entries: section.entries.filter(
      (entry) => entry.found || contains(`${entry.label} ${entry.detail ?? ''}`, typed),
    ),
  });

  const sections = [
    matching({ id: 'tiles', title: 'Places', entries: tiles }),
    ...rex,
    matching({ id: 'detached', title: 'Detached terminals', entries: detached }),
    ...found.map(matching),
  ].filter((section) => section.entries.length > 0);

  return { tiles, sections };
};

const PickerRow = ({ entry, number }: { entry: RexEntry; number?: string }) => {
  const Icon = entry.icon;

  return (
    <ListBoxItem id={entry.id} textValue={entry.label}>
      {entry.window ? (
        <RexThumbnail window={entry.window} />
      ) : (
        <Icon size={16} aria-hidden="true" />
      )}
      <Text slot="label">{entry.label}</Text>
      {entry.window && <RexPrograms window={entry.window} />}
      {entry.detail && <Text slot="description">{entry.detail}</Text>}
      {number && <Keyboard>{number}</Keyboard>}
    </ListBoxItem>
  );
};

type PickerListProps = {
  sections: ReturnType<typeof useListed>['sections'];
  // oxlint-disable-next-line visor/comments -- the number keys pick these, and only while nothing is typed
  numbered: readonly Entry[];
  focused: boolean;
};

const PickerList = ({ sections, numbered, focused }: PickerListProps) => (
  <ListBox
    className="pane-picker-list"
    aria-label="Pane contents"
    items={sections}
    autoFocus={focused && 'first'}
    onAction={(key) => {
      sections
        .flatMap((section) => section.entries)
        .find((entry) => entry.id === key)
        ?.run();
    }}
    renderEmptyState={() => <p className="pane-picker-reason">No matches.</p>}
  >
    {(section) => {
      const tiled = section.id === 'tiles' && numbered.length > 0;

      return (
        <ListBoxSection
          id={section.id}
          className={tiled ? 'pane-picker-tiles' : undefined}
          aria-label={section.title}
        >
          {!tiled && <Header>{section.title}</Header>}
          <Collection items={section.entries} dependencies={[numbered.length]}>
            {(entry) => (
              <PickerRow
                entry={entry}
                number={TILE_KEYS[numbered.findIndex((tile) => tile.id === entry.id)]}
              />
            )}
          </Collection>
        </ListBoxSection>
      );
    }}
  </ListBox>
);

const press = ({ target }: Pick<KeyboardEvent, 'target'>, by: number) =>
  pressMotion(() => target, { motion: by > 0 ? 'down' : 'up', count: Math.abs(by) });

const walk = ({ currentTarget, target }: KeyboardEvent, step: WalkStep) => {
  const frames = [...currentTarget.querySelectorAll('[role="option"]')].map((option) => {
    const { x, y, width, height } = option.getBoundingClientRect();

    return { x, y, width, height, lit: option.matches('[data-focused]') };
  });

  const here = frames.find(({ lit }) => lit) ?? frames[0];
  const next = here && newTabWalk(here, step, frames);
  const by = next ? frames.indexOf(next) - frames.indexOf(here) : 0;

  if (by) press({ target }, by);
};

export const PanePicker = ({ id }: { id: string }) => {
  const [query, setQuery] = useState('');
  const focused = usePaneWindow(({ split }) => split?.layout.focused === id);
  const over = usePaneWindow(({ split }) => split?.picking === id);

  const reason = usePaneWindow(({ split }) => {
    const content = split?.contents[id];

    return content?.kind === 'empty' ? content.reason : undefined;
  });

  const { tiles, sections } = useListed(id, query);
  const numbered = query === '' ? tiles : [];

  const act = (event: KeyboardEvent) => {
    const plain = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
    const step = STEPS[event.key];
    const tile = plain ? numbered[TILE_KEYS.split('').indexOf(event.key)] : undefined;

    if (tile) return () => tile.run();

    if (event.key === 'Escape') return () => (query ? setQuery('') : cancel(id));

    if (matchesAction(event, 'picker.close')) return () => cancel(id);

    if (matchesAction(event, 'picker.next')) return () => press(event, 1);

    if (matchesAction(event, 'picker.previous')) return () => press(event, -1);

    // oxlint-disable-next-line visor/comments -- React Aria moves through a list by its order, one step a press
    if (step && plain && query === '' && event.isTrusted) return () => walk(event, step);

    return undefined;
  };

  return (
    <div
      className="pane-picker"
      data-over={over || undefined}
      {...{ [VIM.pane]: true }}
      onKeyDownCapture={(event) => {
        const run = act(event);

        if (!run) return;

        event.preventDefault();
        event.stopPropagation();
        run();
      }}
    >
      <Autocomplete inputValue={query} onInputChange={setQuery}>
        <TextField
          className="pane-picker-search field-ring"
          aria-label="What goes in this pane?"
          autoFocus={focused}
        >
          <Search size={16} aria-hidden="true" />
          <Input
            {...{ [VIM.paneFocus]: true }}
            data-autofocus
            noPasswordManager
            placeholder="What goes in this pane?"
          />
        </TextField>
        {reason && (
          <p className="pane-picker-reason" role="status">
            {reason}
          </p>
        )}
        <PickerList key={query} sections={sections} numbered={numbered} focused={focused} />
      </Autocomplete>
      <PickerBar id={id} />
    </div>
  );
};
