import { Link, useNavigate } from '@tanstack/react-router';
import type { MemorySummary } from '@visor/shared/memory';
import { ChevronLeft } from 'lucide-react';
import { type FC, type ReactNode, useState } from 'react';
import { Switch, ToggleButton, ToggleButtonGroup } from 'react-aria-components';

import { usedBy } from './entries';
import { flaggedCount } from './memory-words';
import { type Editing, MemoryEntries } from './MemoryEntries';
import { MemoryMeter } from './MemoryMeter';

/** Who reads a memory, in a sentence. */
const Readers: FC<{ memory: MemorySummary }> = ({ memory }) => {
  if (memory.kind === 'project')
    return (
      <p className="settings-section-description">
        Read by every chat, ticket and Board task in <code>{memory.id}</code> and its worktrees.
      </p>
    );

  return (
    <p className="settings-section-description">
      {memory.kind === 'projects'
        ? "Read by every project's chats, tickets and Board tasks."
        : 'Read by chats without a project.'}
    </p>
  );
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
  /** An entry is being edited, which the filter would hide. */
  isDisabled: boolean;
};

// Which entries show is part of the address, so a link can open the flagged ones.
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
  /** The address asks for flagged entries only. */
  showFlagged: boolean;
  /** Memory is off as a whole, so nothing reads this one either. */
  memoryOff: boolean;
  onTurn: (id: string, enabled: boolean) => void;
  onEditingChange: (on: boolean) => void;
};

/** One memory: who reads it, its switch, how full it is and its entries. */
export const MemoryPage: FC<MemoryPageProps> = ({
  memory,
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
          <Switch
            className="switch"
            aria-label={memory.name}
            isSelected={memory.enabled}
            onChange={(enabled) => onTurn(memory.id, enabled)}
          >
            <span className="switch-track" aria-hidden="true" />
          </Switch>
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
          flaggedOnly={flaggedOnly}
          editing={editing}
          onEdit={setEditing}
          onEditingChange={onEditingChange}
        />
      </section>
    </>
  );
};
