import { useQuery } from '@tanstack/react-query';
import type { GitGraphRow, GitTarget } from '@visor/shared/git';
import { Button } from '@visor/ui/controls';
import { X } from 'lucide-react';
import { type FC, type ReactNode, use, useState } from 'react';
import { ToggleButton } from 'react-aria-components';

import { ToolbarEnd } from '@/web/diff/toolbar-end';
import { ClearFilters } from '@/web/shared/filters/FilterMenu';

import { AuthorAvatar } from './AuthorAvatar';
import { AuthorPicker, type PickedAuthor } from './AuthorPicker';
import { BranchPicker } from './BranchPicker';
import { useGitActions } from './git-actions';
import { statusQuery } from './git-api';
import { GitDialogs } from './GitDialogs';
import { useGraphSearch } from './graph-search';
import { GraphRows } from './GraphRows';
import { GraphSearch } from './GraphSearch';
import { useRowKeys } from './row-keys';
import './assets/git.css';

type FilterChipProps = { label: string; value: string; leading?: ReactNode; onRemove: () => void };

const FilterChip: FC<FilterChipProps> = ({ label, value, leading, onRemove }) => (
  <Button
    className="filter-chip git-filter-chip"
    aria-label={`Remove ${label.toLowerCase()} ${value}`}
    onPress={onRemove}
  >
    <span className="git-filter-chip-label">{label}</span>
    {leading}
    <span className="mono">{value}</span>
    <X size={13} aria-hidden="true" />
  </Button>
);

const useGraphFilters = () => {
  const [focus, setFocus] = useState<string[]>([]);
  const [authors, setAuthors] = useState<PickedAuthor[]>([]);
  const [remotes, setRemotes] = useState(true);
  const [hide, setHide] = useState(false);

  return {
    focus,
    setFocus,
    toggleFocus: (name: string) =>
      setFocus(focus.includes(name) ? focus.filter((other) => other !== name) : [...focus, name]),
    authors,
    setAuthors,
    remotes,
    setRemotes,
    hide,
    setHide,
    filters: {
      scope: 'all' as const,
      remotes,
      others: hide ? ('hide' as const) : ('dim' as const),
      ...(focus.length ? { focus } : {}),
      ...(authors.length ? { author: authors.map(({ email }) => email) } : {}),
    },
  };
};

type GraphViewProps = {
  target: GitTarget;
  onOpenCommit: (row: GitGraphRow) => void;
  /** Opens the chat a Code folder's Ask Visor started. */
  onAsked?: (key: string) => void;
};

/** Every branch's history in one graph: searched, focused on some branches, or by some authors. */
export const GraphView: FC<GraphViewProps> = ({ target, onOpenCommit, onAsked }) => {
  const graph = useGraphFilters();
  const search = useGraphSearch(target, graph.filters, 'table');
  const status = useQuery(statusQuery(target));
  const actions = useGitActions(target);
  const rowKeys = useRowKeys();
  const narrowed = graph.focus.length > 0 || graph.authors.length > 0;

  return (
    <section className="git-graph-view" aria-label="Graph" onKeyDown={rowKeys}>
      <header className="git-view-bar" role="toolbar" aria-label="Graph filters">
        <GraphSearch search={search} onOpen={onOpenCommit} />
        <BranchPicker target={target} selected={graph.focus} onChange={graph.setFocus} />
        <AuthorPicker target={target} selected={graph.authors} onChange={graph.setAuthors} />
        <ToggleButton
          className="filter-chip"
          isSelected={graph.remotes}
          onChange={graph.setRemotes}
        >
          Remotes
        </ToggleButton>
        {use(ToolbarEnd)}
      </header>
      {narrowed && (
        <div className="git-filter-chips" role="group" aria-label="Active filters">
          <ToggleButton className="filter-chip" isSelected={graph.hide} onChange={graph.setHide}>
            Hide others
          </ToggleButton>
          {graph.focus.map((name) => (
            <FilterChip
              key={name}
              label="Focus"
              value={name}
              onRemove={() => graph.toggleFocus(name)}
            />
          ))}
          {graph.authors.map((author) => (
            <FilterChip
              key={author.email}
              label="Author"
              value={author.name}
              leading={<AuthorAvatar author={author} size={16} />}
              onRemove={() => graph.setAuthors(graph.authors.filter((other) => other !== author))}
            />
          ))}
          <ClearFilters
            active
            onClear={() => {
              graph.setFocus([]);
              graph.setAuthors([]);
              graph.setHide(false);
            }}
          />
        </div>
      )}
      <GraphRows
        target={target}
        filters={search.filters}
        variant="table"
        label="Commits"
        onOpen={onOpenCommit}
        status={status.data}
        actions={actions}
        jump={search.jump}
        focus={{ names: graph.focus, toggle: graph.toggleFocus }}
        onAsked={onAsked}
      />
      <GitDialogs {...actions.dialogs} />
    </section>
  );
};
