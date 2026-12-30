import { resumePickerCommand } from '@visor/shared/terminal/terminal-chat';
import type {
  TerminalChatHarness,
  TerminalChatSession,
} from '@visor/shared/terminal/terminal-chat';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { Check, ChevronDown, History } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Button, DialogTrigger, GridList, GridListItem, Heading } from 'react-aria-components';

import { PickerSearch } from '~/web/runs/model/PickerSearch';

const formatUpdatedAt = (iso: string) => {
  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) return iso;

  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
};

const matchesSession = (session: TerminalChatSession, query: string) => {
  const needle = query.trim().toLowerCase();

  if (!needle) return true;

  return session.label.toLowerCase().includes(needle) || session.id.toLowerCase().includes(needle);
};

type SessionListProps = {
  items: readonly TerminalChatSession[];
  query: string;
  selectedId: string | null;
  onSelect: (sessionId: string) => void;
  onDismiss: () => void;
};

const SessionList: FC<SessionListProps> = ({ items, query, selectedId, onSelect, onDismiss }) => (
  <div
    className="model-list-scope"
    onKeyDownCapture={(event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onDismiss();
      }
    }}
  >
    <GridList
      className="model-list"
      aria-label="Available sessions"
      items={items}
      selectionMode="single"
      selectedKeys={selectedId ? [selectedId] : []}
      renderEmptyState={() => (
        <p className="model-picker-empty">
          {query.trim() ? 'No matching sessions.' : 'No sessions found in this directory.'}
        </p>
      )}
      onSelectionChange={(keys) => {
        if (keys === 'all') return;

        const [next] = keys;

        if (typeof next !== 'string') return;

        onSelect(next);
        onDismiss();
      }}
    >
      {(session) => {
        const label = session.label;
        const current = session.id === selectedId;

        return (
          <GridListItem
            key={session.id}
            id={session.id}
            textValue={label}
            className="terminal-session-row"
            data-current={current || undefined}
          >
            <span className="terminal-session-text">
              <span className="model-row-name">{label}</span>
              <span className="model-row-id">{formatUpdatedAt(session.updatedAt)}</span>
            </span>
            <span className="model-current" aria-hidden="true">
              {current && <Check size={16} />}
            </span>
          </GridListItem>
        );
      }}
    </GridList>
  </div>
);

type SessionPickerContentProps = {
  harness: TerminalChatHarness;
  candidates: readonly TerminalChatSession[];
  selectedId: string | null;
  onSelect: (sessionId: string) => void;
  onOpenTerminalResume: () => void;
  onDismiss: () => void;
};

const SessionPickerContent: FC<SessionPickerContentProps> = ({
  harness,
  candidates,
  selectedId,
  onSelect,
  onOpenTerminalResume,
  onDismiss,
}) => {
  const isMobile = useIsMobile();
  const [query, setQuery] = useState('');
  const filtered = candidates.filter((session) => matchesSession(session, query));

  return (
    <>
      {!isMobile && (
        <div className="model-picker-heading">
          <Heading slot="title">Resume session</Heading>
          <span className="model-picker-hint">Sessions in this directory</span>
        </div>
      )}
      <div className="model-picker-filters">
        <PickerSearch thing="session" query={query} onChange={setQuery} onDismiss={onDismiss} />
      </div>
      <SessionList
        items={filtered}
        query={query}
        selectedId={selectedId}
        onSelect={onSelect}
        onDismiss={onDismiss}
      />
      <div className="model-picker-footer">
        <span className="model-picker-count" role="status">
          {filtered.length} of {candidates.length} sessions
        </span>
        <Button
          className="model-picker-reset"
          onPress={() => {
            onDismiss();
            onOpenTerminalResume();
          }}
        >
          Open {resumePickerCommand(harness)} in terminal
        </Button>
      </div>
    </>
  );
};

type TerminalSessionPickerProps = {
  harness: TerminalChatHarness;
  candidates: readonly TerminalChatSession[];
  selectedId: string | null;
  onSelect: (sessionId: string) => void;
  onOpenTerminalResume: () => void;
};

export const TerminalSessionPicker: FC<TerminalSessionPickerProps> = ({
  harness,
  candidates,
  selectedId,
  onSelect,
  onOpenTerminalResume,
}) => {
  const [open, setOpen] = useState(false);

  const active = selectedId ? candidates.find((session) => session.id === selectedId) : undefined;

  const label = active ? active.label : 'Resume';

  return (
    <div
      className="runtime-segment runtime-select terminal-chat-session"
      title={`Session: ${label}`}
    >
      <DialogTrigger isOpen={open} onOpenChange={setOpen}>
        <Button className="runtime-control" aria-label={`Session: ${label}`}>
          <History size={15} aria-hidden="true" />
          <span className="runtime-details-text">{label}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </Button>
        <ResponsivePopover
          title="Resume session"
          className="runtime-options model-picker-popover"
          dialogClassName="model-picker-dialog"
          placement="top start"
          offset={7}
        >
          <SessionPickerContent
            harness={harness}
            candidates={candidates}
            selectedId={selectedId}
            onSelect={onSelect}
            onOpenTerminalResume={onOpenTerminalResume}
            onDismiss={() => setOpen(false)}
          />
        </ResponsivePopover>
      </DialogTrigger>
    </div>
  );
};
