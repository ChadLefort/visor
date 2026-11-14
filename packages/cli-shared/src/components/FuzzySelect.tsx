import type { BoxRenderable, ScrollBoxRenderable } from '@opentui/core';
import { TextAttributes } from '@opentui/core';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useFuzzySelectController } from '@visor/cli-shared/utils/fuzzy-select/controller';

import type { NavigationRestore } from '../types/common';
import { FilterInput } from './FilterInput';
import { FuzzySelectRow } from './FuzzySelectRows';
import { KeyHint } from './KeyHint';
import type { SelectMenuItem } from './SelectMenu';

type FuzzySelectProps = {
  items: SelectMenuItem[];
  onSelect: (value: string, restore?: NavigationRestore) => void;
  /** h, q or escape with an empty filter. */
  onBack?: () => void;
  placeholder?: string;
  hideArrow?: boolean;
  initialRestore?: NavigationRestore;
};

const FuzzySelectEmptyState = () => {
  const hex = useHex();

  return (
    <box height="100%">
      <text fg={hex.muted} attributes={TextAttributes.ITALIC}>
        No matches
      </text>
    </box>
  );
};

type FuzzySelectListProps = {
  items: SelectMenuItem[];
  query: string;
  focusIndex: number;
  hideArrow?: boolean;
  scrollboxRef: React.RefObject<ScrollBoxRenderable | null>;
  setItemRef: (index: number, el: BoxRenderable | null) => void;
};

const FuzzySelectList = ({
  items,
  query,
  focusIndex,
  hideArrow,
  scrollboxRef,
  setItemRef,
}: FuzzySelectListProps) => {
  const hex = useHex();

  if (items.length === 0 && query) return <FuzzySelectEmptyState />;

  return (
    <scrollbox
      ref={scrollboxRef}
      height="100%"
      scrollY={true}
      verticalScrollbarOptions={{
        trackOptions: {
          backgroundColor: hex.muted,
          foregroundColor: hex.secondary,
        },
      }}
    >
      {items.map((item, idx) => (
        <FuzzySelectRow
          key={item.value}
          item={item}
          index={idx}
          isFocused={idx === focusIndex}
          hideArrow={hideArrow}
          setItemRef={setItemRef}
        />
      ))}
    </scrollbox>
  );
};

const FuzzySelectHints = () => (
  <KeyHint
    hints={[
      { key: 'j/k', label: 'Navigate' },
      { key: 'ctrl+d/u', label: 'Page' },
      { key: 'gg/G', label: 'Top/Bottom' },
      { key: 'enter', label: 'Select' },
      { key: '/', label: 'Search' },
      { key: 'dd', label: 'Clear' },
      { key: 'h', label: 'Back' },
    ]}
  />
);

export const FuzzySelect = ({
  items,
  onSelect,
  onBack,
  placeholder = 'Type to filter…',
  hideArrow,
  initialRestore,
}: FuzzySelectProps) => {
  const hex = useHex();

  const {
    query,
    setQuery,
    filtered,
    focusIndex,
    scrollboxRef,
    setItemRef,
    isSearching,
    searchStatus,
  } = useFuzzySelectController({
    items,
    onSelect,
    onBack,
    initialRestore,
  });

  return (
    <box flexDirection="column" flexGrow={1} gap={1}>
      <FilterInput
        value={query}
        focused={isSearching}
        onInput={(value) => setQuery(value)}
        placeholder={placeholder}
        idlePlaceholder="Press / to search"
        statusText={searchStatus}
      />

      <box paddingX={2} flexShrink={0}>
        <text fg={hex.muted} wrapMode="none">
          {'─'.repeat(60)}
        </text>
      </box>

      <box flexGrow={1} flexShrink={1} flexBasis={0}>
        <FuzzySelectList
          items={filtered}
          query={query}
          focusIndex={focusIndex}
          hideArrow={hideArrow}
          scrollboxRef={scrollboxRef}
          setItemRef={setItemRef}
        />
      </box>

      <FuzzySelectHints />
    </box>
  );
};
