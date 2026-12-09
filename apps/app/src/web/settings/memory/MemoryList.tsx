import { Link } from '@tanstack/react-router';
import { MEMORY_WORDS } from '@visor/shared/agents/memory';
import type { MemorySummary } from '@visor/shared/agents/memory';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight } from 'lucide-react';
import type { FC } from 'react';
import { SwitchButton, SwitchField } from 'react-aria-components';

import { groupedMemories } from './memory-parts';
import { entryCount, flaggedCount } from './memory-words';

const ALL_PROJECTS_ABOUT = 'What holds in every repository';

type MemoryRowProps = {
  memory: MemorySummary;
  onTurn: (id: string, enabled: boolean) => void;
};

const MemoryRow: FC<MemoryRowProps> = ({ memory, onTurn }) => {
  const flagged = flaggedCount(memory);

  return (
    <li className="memory-row" data-off={!memory.enabled || undefined}>
      <Link
        to="/settings/$section"
        params={{ section: 'memory' }}
        search={(previous) => ({ ...previous, setting: undefined, memory: memory.id })}
        className="memory-row-link"
        {...{ [VIM.item]: true }}
      >
        <span className="memory-row-name">
          <strong>{memory.name}</strong>
          {memory.kind === 'projects' ? (
            <span>{ALL_PROJECTS_ABOUT}</span>
          ) : (
            <span className="memory-row-file">{memory.file}</span>
          )}
        </span>
        <span className="memory-row-facts">
          <span className="memory-row-count">
            {memory.enabled ? entryCount(memory.entries.length) : 'Off'}
          </span>
          {flagged > 0 && <span className="badge badge-warning">{flagged} flagged</span>}
        </span>
        <ChevronRight size={16} aria-hidden="true" className="memory-row-chevron" />
      </Link>
      <SwitchField
        aria-label={memory.name}
        isSelected={memory.enabled}
        onChange={(enabled) => onTurn(memory.id, enabled)}
      >
        <SwitchButton className="switch">
          <span className="switch-track" aria-hidden="true" />
        </SwitchButton>
      </SwitchField>
    </li>
  );
};

type MemoryListProps = {
  memories: readonly MemorySummary[];
  off: boolean;
  onTurn: (id: string, enabled: boolean) => void;
};

export const MemoryList: FC<MemoryListProps> = ({ memories, off, onTurn }) => (
  <section
    className="settings-section memory-card memory-groups"
    data-setting-id="memory.list"
    data-off={off || undefined}
    aria-label="Memories"
  >
    {MEMORY_WORDS.groups.map((group) => {
      const listed = groupedMemories(memories, group.kinds);

      return (
        listed.length > 0 && (
          <div key={group.id} className="memory-group">
            <h2 id={`memory-group-${group.id}`}>{group.title}</h2>
            <ul aria-labelledby={`memory-group-${group.id}`} {...{ [VIM.list]: true }}>
              {listed.map((memory) => (
                <MemoryRow key={memory.id} memory={memory} onTurn={onTurn} />
              ))}
            </ul>
          </div>
        )
      );
    })}
  </section>
);
