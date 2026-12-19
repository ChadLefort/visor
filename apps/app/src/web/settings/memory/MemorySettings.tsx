import { useNavigate, useSearch } from '@tanstack/react-router';
import { MEMORY_WORDS } from '@visor/shared/agents/memory';
import type { MemoryOverview } from '@visor/shared/agents/memory';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { useEffect, useRef, useState } from 'react';
import type { FC } from 'react';

import { useRememberHeights } from '~/web/shared/remembered-heights';

import { useRememberCounts } from '../remembered-counts';
import type { SectionProps } from '../sections';
import { SettingSwitch } from '../SettingSwitch';
import { useMemoryOverview, useMemorySwitches } from './memory-api';
import { groupedMemories, shapeOf } from './memory-parts';
import { MemoryBudgets } from './MemoryBudgets';
import { MemoryList } from './MemoryList';
import { MemoryPage } from './MemoryPage';
import { MemorySkeleton } from './MemorySkeleton';
import { ReviewCard } from './ReviewCard';
import './assets/memory.css';

type Hold = (part: string) => (on: boolean) => void;

const useHold = (onEditingChange: (editing: boolean) => void): Hold => {
  const editing = useRef(new Set<string>());

  return (part) => (on) => {
    if (on) editing.current.add(part);
    else editing.current.delete(part);

    onEditingChange(editing.current.size > 0);
  };
};

type SwitchCardProps = { enabled: boolean; onChange: (enabled: boolean) => void };

const MemorySwitchCard: FC<SwitchCardProps> = ({ enabled, onChange }) => (
  <div className="settings-section memory-card" data-setting-id="memory.enabled">
    <SettingSwitch
      label="Memory"
      description={MEMORY_WORDS.about}
      isSelected={enabled}
      onChange={onChange}
    />
  </div>
);

type MemoryViewProps = {
  saved: MemoryOverview;
  open: string | undefined;
  showFlagged: boolean;
  hold: Hold;
  settings: SettingsValues;
  disabled: boolean;
};

const MemoryView: FC<MemoryViewProps> = ({
  saved,
  open,
  showFlagged,
  hold,
  settings,
  disabled,
}) => {
  const { overview, turn } = useMemorySwitches(saved);
  const memory = overview.memories.find((each) => each.id === open);
  const [view, setView] = useState<HTMLDivElement | null>(null);
  const onTurn = (id: string, enabled: boolean) => turn({ id, enabled });
  const navigate = useNavigate();
  const gone = open !== undefined && !memory;

  useEffect(() => {
    if (!gone) return;

    void navigate({
      to: '/settings/$section',
      params: { section: 'memory' },
      search: ({ memory: _memory, entries: _entries, ...previous }) => previous,
      replace: true,
    });
  }, [gone, navigate]);

  useRememberHeights(shapeOf(Boolean(memory)), view);

  if (memory) {
    return (
      <div ref={setView} className="memory-settings">
        <MemoryPage
          key={memory.id}
          memory={memory}
          entryLimit={overview.entryLimit}
          showFlagged={showFlagged}
          memoryOff={!overview.enabled}
          onTurn={onTurn}
          onEditingChange={hold('entry')}
        />
      </div>
    );
  }

  return (
    <div ref={setView} className="memory-settings">
      <p className="settings-section-description">{MEMORY_WORDS.intro}</p>
      <MemorySwitchCard enabled={overview.enabled} onChange={(enabled) => turn({ enabled })} />
      <ReviewCard overview={overview} onEditingChange={hold('review')} />
      <MemoryList memories={overview.memories} off={!overview.enabled} onTurn={onTurn} />
      <MemoryBudgets settings={settings} disabled={disabled} />
    </div>
  );
};

export const MemorySettings: FC<SectionProps> = ({ onEditingChange, value, disabled }) => {
  const overview = useMemoryOverview();
  const open = useSearch({ strict: false, select: (search) => search.memory });
  const show = useSearch({ strict: false, select: (search) => search.entries });
  const hold = useHold(onEditingChange);

  useRememberCounts(
    overview.data &&
      Object.fromEntries(
        MEMORY_WORDS.groups.map((group) => [
          `memory:${group.id}`,
          groupedMemories(overview.data.memories, group.kinds).length,
        ]),
      ),
  );

  if (overview.isPending) return <MemorySkeleton open={Boolean(open)} />;

  const notice = overview.error && (
    <ErrorNotice retry={() => void overview.refetch()}>{errorText(overview.error)}</ErrorNotice>
  );

  if (!overview.data) return notice;

  return (
    <>
      {notice}
      <MemoryView
        saved={overview.data}
        open={open}
        showFlagged={show === 'flagged'}
        hold={hold}
        settings={value}
        disabled={disabled}
      />
    </>
  );
};
