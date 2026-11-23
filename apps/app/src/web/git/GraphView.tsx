import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { useQuery } from '@tanstack/react-query';
import type { GitGraphRow, GitTarget } from '@visor/shared/git';
import { Button, Input } from '@visor/ui/controls';
import { X } from 'lucide-react';
import { type FC, useState } from 'react';
import { Checkbox, SearchField } from 'react-aria-components';

import { BranchPicker } from './BranchPicker';
import { useGitActions } from './git-actions';
import { statusQuery } from './git-api';
import { GitDialogs } from './GitDialogs';
import { GraphRows } from './GraphRows';
import { useRowKeys } from './row-keys';
import './assets/git.css';

type GraphViewProps = { target: GitTarget; onOpenCommit: (row: GitGraphRow) => void };

/** Every branch's history in one graph, narrowed to some branches, without remotes, or by message. */
export const GraphView: FC<GraphViewProps> = ({ target, onOpenCommit }) => {
  const [refs, setRefs] = useState<string[]>([]);
  const [remotes, setRemotes] = useState(true);
  const [search, setSearch] = useState('');
  const [query] = useDebouncedValue(search.trim(), { wait: 250 });
  const status = useQuery(statusQuery(target));
  const actions = useGitActions(target);
  const rowKeys = useRowKeys();

  return (
    <section className="git-graph-view" aria-label="Graph" onKeyDown={rowKeys}>
      <header className="git-view-bar" role="toolbar" aria-label="Graph filters">
        <BranchPicker target={target} selected={refs} onChange={setRefs} />
        {refs.map((ref) => (
          <Button
            key={ref}
            className="button git-chip mono"
            aria-label={`Stop drawing ${ref}`}
            onPress={() => setRefs(refs.filter((other) => other !== ref))}
          >
            {ref}
            <X size={12} aria-hidden="true" />
          </Button>
        ))}
        <SearchField
          aria-label="Filter commits"
          value={search}
          onChange={setSearch}
          className="git-graph-search"
        >
          <Input placeholder="Filter commits" />
        </SearchField>
        <Checkbox isSelected={remotes} onChange={setRemotes} className="checkbox">
          Remotes
        </Checkbox>
      </header>
      <div className="git-graph-head" aria-hidden="true">
        <span>Graph</span>
        <span>Commit</span>
        <span>Author</span>
        <span>Date</span>
        <span>SHA</span>
      </div>
      <GraphRows
        target={target}
        filters={{
          scope: 'all',
          remotes,
          ...(refs.length ? { ref: refs } : {}),
          ...(query ? { query } : {}),
        }}
        variant="table"
        label="Commits"
        onOpen={onOpenCommit}
        status={status.data}
        actions={actions}
      />
      <GitDialogs {...actions.dialogs} />
    </section>
  );
};
