import { Input, Modal } from '@visor/ui/controls/controls';
import { InstanceBadge } from '@visor/ui/marks/InstanceBadge';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { usePickerKeys } from '@visor/ui/vim/usePickerKeys';
import { VimMode } from '@visor/ui/vim/VimMode';
import { Search } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import {
  Autocomplete,
  Collection,
  Dialog,
  Header,
  Keyboard,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  ModalOverlay,
  Text,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  useFilter,
} from 'react-aria-components';

import './assets/command-palette.css';

import { PaletteFooter } from './PaletteFooter';
import { usePaletteSections } from './usePaletteSections';
import type { Entry, PaletteCategory, Section } from './useSearchSections';

const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'chats', label: 'Chats' },
  { id: 'tickets', label: 'Tickets' },
  { id: 'projects', label: 'Projects' },
  { id: 'jira', label: 'Jira' },
  { id: 'github', label: 'GitHub' },
  { id: 'actions', label: 'Actions' },
] as const;

const SEARCHED: Partial<Record<PaletteCategory, string>> = { jira: 'Jira', github: 'GitHub' };

type EmptyProps = { category: PaletteCategory; searching: boolean; short: boolean };

const emptyMessage = ({ category, searching, short }: EmptyProps) => {
  const service = SEARCHED[category];

  if (service && short) return `Type to search ${service}.`;

  if (searching) return service ? `Searching ${service}…` : 'Searching…';

  return 'No matches.';
};

type PaletteHeaderProps = {
  focusSearch: boolean;
  category: PaletteCategory;
  services: { jira: boolean; github: boolean };
  keys: ReturnType<typeof usePickerKeys>;
  onCategory: (category: PaletteCategory) => void;
};

const PaletteHeader: FC<PaletteHeaderProps> = ({
  focusSearch,
  category,
  services,
  keys,
  onCategory,
}) => (
  <div
    className="command-palette-header"
    {...{ [VIM.mode]: keys.mode }}
    onKeyDownCapture={keys.onKeyDownCapture}
    onFocusCapture={keys.onFocusCapture}
  >
    <TextField
      className="command-palette-search field-ring"
      aria-label="Search Visor"
      autoFocus={focusSearch}
      {...{ [VIM.pane]: true }}
    >
      <Search size={18} aria-hidden="true" />
      <Input {...{ [VIM.paneFocus]: true }} noPasswordManager placeholder="Search Visor…" />
      <VimMode mode={keys.mode} />
    </TextField>
    <ToggleButtonGroup
      className="command-palette-filters"
      aria-label="Search category"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[category]}
      {...{ [VIM.pane]: true, [VIM.tabs]: true }}
      onSelectionChange={(selected) => {
        const next = CATEGORIES.find((item) => selected.has(item.id));

        if (next) onCategory(next.id);
      }}
    >
      {CATEGORIES.filter(
        (item) =>
          (services.jira || item.id !== 'jira') && (services.github || item.id !== 'github'),
      ).map((item) => (
        <ToggleButton key={item.id} id={item.id} className="button">
          {item.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  </div>
);

type PaletteRowProps = { entry: Entry; close: () => void };

const PaletteRow: FC<PaletteRowProps> = ({ entry, close }) => {
  const Icon = entry.icon;

  return (
    <ListBoxItem
      id={entry.id}
      textValue={`${entry.label} ${entry.detail ?? ''}`}
      onPress={(event) => {
        // Replace selection otherwise requires a double click for mouse actions.
        if (event.pointerType === 'mouse') {
          entry.run();
          close();
        }
      }}
    >
      {entry.instance ? (
        <InstanceBadge {...entry.instance} />
      ) : (
        <Icon size={16} aria-hidden="true" />
      )}
      <Text slot="label">{entry.label}</Text>
      {entry.detail && <Text slot="description">{entry.detail}</Text>}
      {entry.shortcut && <Keyboard>{entry.shortcut}</Keyboard>}
    </ListBoxItem>
  );
};

type PaletteResultsProps = {
  sections: Section[];
  entries: Entry[];
  active: Entry | undefined;
  select: (id: string | undefined) => void;
  close: () => void;
  focusResults: boolean;
  empty: EmptyProps;
};

const PaletteResults: FC<PaletteResultsProps> = ({
  sections,
  entries,
  active,
  select,
  close,
  focusResults,
  empty,
}) => (
  <ListBox
    className="command-palette-list"
    aria-label="Search results"
    items={sections}
    autoFocus={focusResults ? 'first' : undefined}
    selectionMode="single"
    selectionBehavior="replace"
    disallowEmptySelection
    selectedKeys={active ? [active.id] : []}
    onSelectionChange={(selection) => {
      if (selection !== 'all') select([...selection][0]?.toString());
    }}
    onAction={(id) => {
      entries.find((entry) => entry.id === id)?.run();
      close();
    }}
    renderEmptyState={() => <p className="command-palette-empty">{emptyMessage(empty)}</p>}
  >
    {(section) => (
      <ListBoxSection id={section.id} className="command-palette-section">
        <Header>{section.title}</Header>
        <Collection items={section.entries}>
          {(entry) => <PaletteRow entry={entry} close={close} />}
        </Collection>
      </ListBoxSection>
    )}
  </ListBox>
);

type PaletteContentProps = { close: () => void; autoFocus: boolean };

const PaletteContent: FC<PaletteContentProps> = ({ close, autoFocus }) => {
  const [category, setCategory] = useState<PaletteCategory>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string>();
  const { sections, services, searching, short } = usePaletteSections(category, query);
  const { contains } = useFilter({ sensitivity: 'base' });
  const keys = usePickerKeys({ onClose: close });

  // Jira and GitHub already matched the query, perhaps on text the row doesn't show.
  const allEntries = sections.flatMap((section) => section.entries);

  const entries = query
    ? allEntries.filter(
        (entry) => entry.found || contains(`${entry.label} ${entry.detail ?? ''}`, query),
      )
    : allEntries;

  const found = query
    ? new Set(entries.flatMap((entry) => (entry.found ? [entry.id] : [])))
    : undefined;

  const active = entries.find((entry) => entry.id === selected) ?? entries[0];

  return (
    <Autocomplete
      inputValue={query}
      onInputChange={(value) => {
        setQuery(value);
        setSelected(undefined);
      }}
      filter={
        query
          ? (text, input, node) => Boolean(found?.has(String(node.key))) || contains(text, input)
          : undefined
      }
    >
      <PaletteHeader
        focusSearch={autoFocus}
        category={category}
        services={services}
        keys={keys}
        onCategory={(next) => {
          setCategory(next);
          setSelected(undefined);
        }}
      />
      <PaletteResults
        sections={sections}
        entries={entries}
        active={active}
        select={setSelected}
        close={close}
        focusResults={autoFocus}
        empty={{ category, searching, short }}
      />
      <PaletteFooter
        isDisabled={!active}
        onOpen={() => {
          active?.run();
          close();
        }}
      />
    </Autocomplete>
  );
};

type PaletteDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  autoFocus: boolean;
};

export const PaletteDialog: FC<PaletteDialogProps> = ({ open, onOpenChange, autoFocus }) => (
  <ModalOverlay
    className="command-palette-overlay"
    isOpen={open}
    onOpenChange={onOpenChange}
    isDismissable
    data-command-palette-overlay
  >
    <Modal className="command-palette">
      <Dialog className="command-palette-dialog" aria-label="Command palette">
        <PaletteContent close={() => onOpenChange(false)} autoFocus={autoFocus} />
      </Dialog>
    </Modal>
  </ModalOverlay>
);
