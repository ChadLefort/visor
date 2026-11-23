import type { DiffScope } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import { ListBox, ListBoxItem, Popover, Select, SelectValue } from 'react-aria-components';

import { SCOPE_LABELS, SCOPES } from '@/web/diff/scopes';
import { useWorkspaceDiff } from '@/web/diff/useWorkspaceDiff';

import type { GitView } from './git-views';
import { GitPanel } from './GitPanel';

/** What a chat's Git window shows in its middle: a comparison's diff, or one of Git's views. */
export type ChatGitView = { kind: 'diff'; scope: DiffScope; file?: string } | GitView;

type ScopePickerProps = { scope: DiffScope; onScope: (scope: DiffScope) => void };

const ScopePicker: FC<ScopePickerProps> = ({ scope, onScope }) => (
  <Select
    aria-label="Compare"
    className="git-scope"
    selectedKey={scope}
    onSelectionChange={(key) => {
      const next = SCOPES.find((item) => item === key);

      if (next) onScope(next);
    }}
  >
    <Button className="button">
      <SelectValue />
      <ChevronDown size={14} aria-hidden="true" />
    </Button>
    <Popover className="popover">
      <ListBox className="menu">
        {SCOPES.map((id) => (
          <ListBoxItem key={id} id={id}>
            {SCOPE_LABELS[id].full}
          </ListBoxItem>
        ))}
      </ListBox>
    </Popover>
  </Select>
);

type ScopeFilesProps = { ticketKey: string; scope: DiffScope; onOpen: (file: string) => void };

// Against main or the base, the files only read: staging is for the working tree.
const ScopeFiles: FC<ScopeFilesProps> = ({ ticketKey, scope, onOpen }) => {
  const diff = useWorkspaceDiff(ticketKey, scope);

  return (
    <ListBox
      aria-label={SCOPE_LABELS[scope].full}
      className="git-change-list"
      items={(diff.data?.files ?? []).map((file) => ({ id: file.name, file }))}
      onAction={(name) => onOpen(String(name))}
      renderEmptyState={() => (diff.isPending ? 'Reading the diff…' : 'No changes')}
    >
      {({ file }) => (
        <ListBoxItem textValue={file.name} className="git-change-row mono">
          {file.name}
        </ListBoxItem>
      )}
    </ListBox>
  );
};

type ChatGitPanelProps = {
  ticketKey: string;
  scope: DiffScope;
  onScope: (scope: DiffScope) => void;
  tab: 'changes' | 'history';
  onTab: (tab: 'changes' | 'history') => void;
  onOpen: (view: ChatGitView) => void;
  showing?: ChatGitView;
};

/** A chat's Git, for its checkout: the working tree stages, main and the base only compare. */
export const ChatGitPanel: FC<ChatGitPanelProps> = ({
  ticketKey,
  scope,
  onScope,
  onOpen,
  showing,
  ...tabs
}) => (
  <GitPanel
    target={{ key: ticketKey }}
    {...tabs}
    onOpenFile={(path, side) => onOpen({ kind: 'change', side, path })}
    onOpenCommit={(row) => onOpen({ kind: 'commit', id: row.id })}
    selectedCommit={showing?.kind === 'commit' ? showing.id : undefined}
    changesBar={<ScopePicker scope={scope} onScope={onScope} />}
    changes={
      scope === 'working' ? undefined : (
        <ScopeFiles
          ticketKey={ticketKey}
          scope={scope}
          onOpen={(file) => onOpen({ kind: 'diff', scope, file })}
        />
      )
    }
  />
);
