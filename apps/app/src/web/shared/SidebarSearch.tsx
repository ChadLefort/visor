import { useCommands } from '@visor/ui/commands/registry';
import { Button, Input } from '@visor/ui/controls';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { Search, X } from 'lucide-react';
import { type FC, type FocusEvent, type Ref, use, useId, useRef, useState } from 'react';
import { SearchField } from 'react-aria-components';
import { createPortal } from 'react-dom';

import { FilterMenu } from './filters/FilterMenu';
import type { FilterOption } from './filters/filters';
import { FILTER_COMMAND } from './filters/useFilterShortcut';
import { SidebarSearchSlot } from './sidebar-search-slot';
import './assets/sidebar-search.css';

const useSearchExpansion = (query: string, docked: boolean) => {
  const [open, setOpen] = useState(false);
  // A dialog the search sits in, like a phone's sidebar sheet, which keeps focus inside it, so the
  // bar over the keyboard goes in it too.
  const [host, setHost] = useState<HTMLElement | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const focusRequested = useRef(false);
  const expanded = open || query.length > 0;

  const focusInput = (element: HTMLInputElement | null) => {
    input.current = element;

    if (element && focusRequested.current) {
      focusRequested.current = false;
      element.focus();
    }
  };

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const toggle = () => {
    // A phone's bar closes on the button, typed text or not, and opens again over the keyboard.
    if (docked && open) {
      close();

      return;
    }

    if (query && input.current) {
      input.current.focus();

      return;
    }

    if (!open) setHost(trigger.current?.closest<HTMLElement>('[role="dialog"]') ?? null);

    focusRequested.current = !open;
    setOpen(!open);

    if (open) trigger.current?.focus();
  };

  // ⌘F: the field, opened if it's folded away, with its text selected to type over.
  const reveal = () => {
    if (input.current) {
      input.current.focus();
      input.current.select();

      return;
    }

    setHost(trigger.current?.closest<HTMLElement>('[role="dialog"]') ?? null);
    focusRequested.current = true;
    setOpen(true);
  };

  const blur = (event: FocusEvent<HTMLElement>) => {
    // React Aria's iOS focus events omit relatedTarget after the input already has focus.
    const next = event.relatedTarget ?? event.currentTarget.ownerDocument.activeElement;

    if (!query && !event.currentTarget.contains(next)) setOpen(false);
  };

  return {
    open,
    expanded,
    host,
    trigger,
    input: focusInput,
    toggle,
    reveal,
    blur,
    keepOpen: () => setOpen(true),
    close,
  };
};

type SidebarSearchInputProps = {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit?: (value: string) => void;
  onClear?: () => void;
  onFocus: () => void;
  input: Ref<HTMLInputElement>;
  id?: string;
};

const SidebarSearchInput: FC<SidebarSearchInputProps> = ({
  label,
  placeholder,
  value,
  onChange,
  onSubmit,
  onClear,
  onFocus,
  input,
  id,
}) => (
  <SearchField
    className="search-field"
    aria-label={label}
    value={value}
    onChange={onChange}
    onSubmit={onSubmit}
    onClear={onClear}
  >
    <Input id={id} noPasswordManager ref={input} placeholder={placeholder} onFocus={onFocus} />
    <Button slot="clear" className="icon-button" aria-label="Clear search">
      <X size={14} aria-hidden="true" />
    </Button>
  </SearchField>
);

/**
 * A phone's filter field, docked over the keyboard where the thumb is, so the list it narrows stays
 * in view behind it. Done puts the keyboard away and keeps what's typed.
 */
type FilterBarProps = { host: HTMLElement | null; onDone: () => void; children: React.ReactNode };

const FilterBar: FC<FilterBarProps> = ({ host, onDone, children }) =>
  typeof document !== 'undefined' &&
  createPortal(
    <div className="mobile-filter-bar">
      {children}
      <Button className="button button-quiet mobile-filter-done" onPress={onDone}>
        Done
      </Button>
    </div>,
    host ?? document.body,
  );

// A phone has no room beside the button, so the field opens in a bar over the keyboard instead;
// `shown` says whether the field shows, and `closes` whether the button closes it.
const useSearchLayout = (value: string) => {
  const docked = useIsMobile();
  const search = useSearchExpansion(value, docked);

  return {
    ...search,
    docked,
    shown: docked ? search.open : search.expanded,
    closes: docked ? search.open : search.expanded && !value,
    filtering: docked && Boolean(value),
  };
};

type FieldPlaceProps = { search: ReturnType<typeof useSearchLayout>; children: React.ReactNode };

// Beside the button, or in the bar over a phone's keyboard.
const FieldPlace: FC<FieldPlaceProps> = ({ search, children }) => {
  if (!search.shown) return null;

  return search.docked ? (
    <FilterBar host={search.host} onDone={search.close}>
      {children}
    </FilterBar>
  ) : (
    children
  );
};

type SidebarSearchProps = {
  label: string;
  fieldLabel?: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit?: (value: string) => void;
  onClear?: () => void;
  /** ⌘F's label, for a page whose search this is; it brings the field up. */
  shortcut?: string;
  /** The field's id, for a page that moves focus to it. */
  inputId?: string;
  children?: React.ReactNode;
};

export const SidebarSearch: FC<SidebarSearchProps> = ({
  label,
  fieldLabel = label,
  placeholder,
  value,
  onChange,
  onSubmit,
  onClear,
  shortcut,
  inputId,
  children,
}) => {
  const search = useSearchLayout(value);
  const { trigger, input, toggle, reveal, blur, keepOpen, shown, closes } = search;
  const contentId = useId();
  const slot = use(SidebarSearchSlot);

  const field = (
    <SidebarSearchInput
      label={fieldLabel}
      placeholder={placeholder}
      input={input}
      id={inputId}
      value={value}
      onSubmit={onSubmit}
      onClear={onClear}
      // Focused, it stays open even once its text goes, as a page clearing it leaves it.
      onFocus={keepOpen}
      onChange={(query) => {
        keepOpen();
        onChange(query);
      }}
    />
  );

  useCommands(shortcut ? [{ ...FILTER_COMMAND, label: shortcut, run: reveal }] : []);

  const row = (
    <section
      className="sidebar-search"
      aria-label={label}
      data-expanded={shown || undefined}
      data-filtering={search.filtering || undefined}
      // A phone's bar stays until Done or the button, as tapping the list it narrows leaves it.
      onBlurCapture={search.docked ? undefined : blur}
    >
      <div className="conversation-search-input" id={contentId}>
        <FieldPlace search={search}>{field}</FieldPlace>
      </div>
      <Button
        ref={trigger}
        className="icon-button conversation-search-trigger"
        aria-label={closes ? 'Close search' : label}
        aria-expanded={shown}
        aria-controls={contentId}
        onPress={toggle}
      >
        {closes ? <X size={18} aria-hidden="true" /> : <Search size={18} aria-hidden="true" />}
      </Button>
      {children}
    </section>
  );

  return slot ? createPortal(row, slot) : row;
};

type SidebarFiltersProps = {
  label: string;
  options: readonly FilterOption[];
  total: number;
  value: readonly string[];
  onChange: (value: string[]) => void;
};

// A choice that would show nothing, or everything, stays out of the way unless it's a chosen one.
// With none left the button stays, so the row doesn't shift as a search narrows the list.
export const SidebarFilters: FC<SidebarFiltersProps> = ({
  label,
  options,
  total,
  value,
  onChange,
}) => {
  const chosen = new Set(value);

  const useful = options.filter(
    (option) => chosen.has(option.id) || (option.count > 0 && option.count < total),
  );

  return (
    <FilterMenu
      label={label}
      options={useful.length ? useful : options}
      value={value}
      onChange={onChange}
      iconOnly
    />
  );
};
