import { useNavigate, useSearch } from '@tanstack/react-router';
import type { MemoryOverview } from '@visor/shared/memory';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { type FC, useEffect, useState } from 'react';
import { Switch } from 'react-aria-components';

import { useRememberHeights } from '@/web/shared/remembered-heights';

import { useRememberCounts } from '../remembered-counts';
import { useMemoryOverview, useMemorySwitches } from './memory-api';
import {
  groupedMemories,
  MEMORY_ABOUT,
  MEMORY_GROUPS,
  MEMORY_INTRO,
  shapeOf,
} from './memory-parts';
import { MemoryList } from './MemoryList';
import { MemoryPage } from './MemoryPage';
import { MemorySkeleton } from './MemorySkeleton';
import { ReviewCard } from './ReviewCard';
import './assets/memory.css';

type SwitchCardProps = { enabled: boolean; onChange: (enabled: boolean) => void };

const MemorySwitchCard: FC<SwitchCardProps> = ({ enabled, onChange }) => (
  <div className="settings-section memory-card" data-setting-id="memory.enabled">
    <Switch className="switch" isSelected={enabled} onChange={onChange} data-setting-field>
      <span className="settings-switch-label memory-card-title" data-setting-label>
        <strong>Memory</strong>
        <span>{MEMORY_ABOUT}</span>
      </span>
      <span className="switch-track" aria-hidden="true" />
    </Switch>
  </div>
);

type MemoryViewProps = {
  saved: MemoryOverview;
  open: string | undefined;
  showFlagged: boolean;
};

const MemoryView: FC<MemoryViewProps> = ({ saved, open, showFlagged }) => {
  const { overview, turn } = useMemorySwitches(saved);
  const memory = overview.memories.find((each) => each.id === open);
  const [view, setView] = useState<HTMLDivElement | null>(null);
  const onTurn = (id: string, enabled: boolean) => turn({ id, enabled });
  const navigate = useNavigate();
  const gone = open !== undefined && !memory;

  // An address naming a memory that's no longer there shows the list, and stops naming it.
  useEffect(() => {
    if (!gone) return;

    void navigate({
      to: '/settings/$section',
      params: { section: 'memory' },
      search: ({ memory: _memory, entries: _entries, ...previous }) => previous,
      replace: true,
    });
  }, [gone, navigate]);

  // How tall each part was, for the next visit's bones.
  useRememberHeights(shapeOf(Boolean(memory)), view);

  if (memory)
    return (
      <div ref={setView} className="memory-settings">
        <MemoryPage
          key={memory.id}
          memory={memory}
          showFlagged={showFlagged}
          memoryOff={!overview.enabled}
          onTurn={onTurn}
        />
      </div>
    );

  return (
    <div ref={setView} className="memory-settings">
      <p className="settings-section-description">{MEMORY_INTRO}</p>
      <MemorySwitchCard enabled={overview.enabled} onChange={(enabled) => turn({ enabled })} />
      <ReviewCard overview={overview} />
      <MemoryList memories={overview.memories} off={!overview.enabled} onTurn={onTurn} />
    </div>
  );
};

/** Settings, Memory: the switch, the scheduled review, and every memory with its entries. */
export const MemorySettings: FC = () => {
  const overview = useMemoryOverview();
  const open = useSearch({ strict: false, select: (search) => search.memory });
  const show = useSearch({ strict: false, select: (search) => search.entries });

  useRememberCounts(
    overview.data &&
      Object.fromEntries(
        MEMORY_GROUPS.map((group) => [
          `memory:${group.id}`,
          groupedMemories(overview.data.memories, group.kinds).length,
        ]),
      ),
  );

  if (overview.isPending) return <MemorySkeleton open={Boolean(open)} />;

  const notice = overview.error && (
    <ErrorNotice retry={() => void overview.refetch()}>{errorText(overview.error)}</ErrorNotice>
  );

  // A failed background refetch keeps the page and anything being edited.
  if (!overview.data) return notice;

  return (
    <>
      {notice}
      <MemoryView saved={overview.data} open={open} showFlagged={show === 'flagged'} />
    </>
  );
};
