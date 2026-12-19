import { Link, useNavigate } from '@tanstack/react-router';
import { MEMORY_WORDS } from '@visor/shared/agents/memory';
import type { MemorySummary } from '@visor/shared/agents/memory';
import { ChevronLeft } from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { SwitchButton, SwitchField, ToggleButton, ToggleButtonGroup } from 'react-aria-components';

import { usedBy } from './entries';
import { flaggedCount } from './memory-words';
import { MemoryEntries } from './MemoryEntries';
import type { Editing } from './MemoryEntries';
import { MemoryMeter } from './MemoryMeter';

const Readers: FC<{ memory: MemorySummary }> = ({ memory }) => {
  if (memory.kind === 'project') {
    const [before, after] = MEMORY_WORDS.readers.project;

    return (
      <p className="settings-section-description">
        {before}
        <code>{memory.id}</code>
        {after}
      </p>
    );
  }

  return <p className="settings-section-description">{MEMORY_WORDS.readers[memory.kind]}</p>;
};

const ToList: FC<{ className?: string; children: ReactNode }> = ({ className, children }) => (
  <Link
    to="/settings/$section"
    params={{ section: 'memory' }}
    search={({ memory: _memory, entries: _entries, ...previous }) => previous}
    className={className}
  >
    {children}
  </Link>
);

// Memory as a whole is off, which the list shows; here it's said once, with the way there.
const MemoryOffNote: FC = () => (
  <p className="settings-section-description memory-off-note">
    Memory is off, so nothing reads or saves this. <ToList>Back to Memory</ToList>
  </p>
);

type FilterProps = {
  total: number;
  flagged: number;
  flaggedOnly: boolean;
  isDisabled: boolean;
};

const EntryFilter: FC<FilterProps> = ({ total, flagged, flaggedOnly, isDisabled }) => {
  const navigate = useNavigate();

  return (
    <ToggleButtonGroup
      className="filter-chips"
      aria-label="Show entries"
      selectionMode="single"
      disallowEmptySelection
      isDisabled={isDisabled}
      selectedKeys={[flaggedOnly ? 'flagged' : 'all']}
      onSelectionChange={(keys) =>
        void navigate({
          to: '/settings/$section',
          params: { section: 'memory' },
          search: (previous) => ({
            ...previous,
            entries: keys.has('flagged') ? ('flagged' as const) : undefined,
          }),
          replace: true,
        })
      }
    >
      <ToggleButton id="all" className="filter-chip">
        All
        <span className="filter-chip-count">{total}</span>
      </ToggleButton>
      {flagged > 0 && (
        <ToggleButton id="flagged" className="filter-chip">
          Flagged
          <span className="filter-chip-count">{flagged}</span>
        </ToggleButton>
      )}
    </ToggleButtonGroup>
  );
};

type MemoryPageProps = {
  memory: MemorySummary;
  entryLimit: number;
  showFlagged: boolean;
  memoryOff: boolean;
  onTurn: (id: string, enabled: boolean) => void;
  onEditingChange: (on: boolean) => void;
};

export const MemoryPage: FC<MemoryPageProps> = ({
  memory,
  entryLimit,
  showFlagged,
  memoryOff,
  onTurn,
  onEditingChange,
}) => {
  const flagged = flaggedCount(memory);
  const flaggedOnly = showFlagged && flagged > 0;
  const [editing, setEditing] = useState<Editing>();
  const [filteredBy, setFilteredBy] = useState(flaggedOnly);

  // The filter is off while an entry is edited, but the address can still change it, as Back does
  // once the owner has let the edit go: then the editor closes with it.
  if (filteredBy !== flaggedOnly) {
    setFilteredBy(flaggedOnly);
    setEditing(undefined);
  }

  return (
    <>
      <ToList className="button button-quiet memory-back">
        <ChevronLeft size={18} aria-hidden="true" />
        Memory
      </ToList>
      <section
        className="card memory-page"
        data-off={!memory.enabled || undefined}
        data-memory-off={memoryOff || undefined}
        aria-labelledby="memory-page-title"
      >
        <header className="memory-page-header">
          <h2 id="memory-page-title">{memory.name}</h2>
          <SwitchField
            aria-label={memory.name}
            isSelected={memory.enabled}
            onChange={(enabled) => onTurn(memory.id, enabled)}
          >
            <SwitchButton className="switch">
              <span className="switch-track" aria-hidden="true" />
            </SwitchButton>
          </SwitchField>
        </header>
        {memoryOff && <MemoryOffNote />}
        <Readers memory={memory} />
        <div className="memory-page-facts">
          {memory.entries.length > 0 && (
            <EntryFilter
              total={memory.entries.length}
              flagged={flagged}
              flaggedOnly={flaggedOnly}
              isDisabled={editing !== undefined}
            />
          )}
          <MemoryMeter
            name={memory.name}
            used={usedBy(memory.entries.map((entry) => entry.text))}
            limit={memory.limit}
          />
        </div>
        <MemoryEntries
          memory={memory}
          entryLimit={entryLimit}
          flaggedOnly={flaggedOnly}
          editing={editing}
          onEdit={setEditing}
          onEditingChange={onEditingChange}
        />
      </section>
    </>
  );
};
