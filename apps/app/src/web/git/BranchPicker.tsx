import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { GitRef, GitTarget } from '@visor/shared/git';
import { Check, Cloud, GitBranch, type LucideIcon, Tag } from 'lucide-react';
import { type FC, useState } from 'react';
import {
  Collection,
  Header,
  ListBox,
  ListBoxItem,
  ListBoxLoadMoreItem,
  ListBoxSection,
  Text,
} from 'react-aria-components';

import { refsQuery } from './git-api';
import { GraphPicker } from './GraphPicker';

type Kind = GitRef['kind'];

const ICONS: Record<Kind, LucideIcon> = { branch: GitBranch, remote: Cloud, tag: Tag };

// A branch and a tag may share a name, so options are keyed by both; focus names them alone.
const keyOf = (ref: Pick<GitRef, 'kind' | 'name'>) => `${ref.kind}:${ref.name}`;

type RefOptionProps = { gitRef: GitRef; head: boolean };

const RefOption: FC<RefOptionProps> = ({ gitRef, head }) => {
  const Icon = ICONS[gitRef.kind];

  return (
    <ListBoxItem id={keyOf(gitRef)} textValue={gitRef.name} className="git-ref-option">
      {({ isSelected }) => (
        <>
          <Icon size={15} aria-hidden="true" />
          <Text slot="label" className="mono">
            {gitRef.name}
          </Text>
          {head && (
            <span className="git-pill" data-kind="head">
              HEAD
            </span>
          )}
          <span className="filter-option-check" aria-hidden="true">
            {isSelected && <Check size={16} />}
          </span>
        </>
      )}
    </ListBoxItem>
  );
};

const useRefPages = (target: GitTarget, term: string) => {
  const kinds = {
    branch: useInfiniteQuery(refsQuery(target, 'branch', term)),
    remote: useInfiniteQuery(refsQuery(target, 'remote', term)),
    tag: useInfiniteQuery(refsQuery(target, 'tag', term)),
  };

  const refs = (kind: Kind) => (kinds[kind].data?.pages ?? []).flatMap((page) => page.refs);
  const next = Object.values(kinds).find((query) => query.hasNextPage);

  return {
    refs,
    pending: Object.values(kinds).some((query) => query.isPending),
    loadMore: next ? () => void next.fetchNextPage() : undefined,
    loading: Object.values(kinds).some((query) => query.isFetchingNextPage),
  };
};

const SECTIONS = [
  ['branch', 'Local'],
  ['remote', 'Remote'],
  ['tag', 'Tags'],
] as const;

type BranchPickerProps = {
  target: GitTarget;
  /** The focused branches, remote branches and tags, by name. */
  selected: readonly string[];
  onChange: (names: string[]) => void;
};

/** Every branch, remote branch and tag, searched and paged by the server, to focus the graph on. */
export const BranchPicker: FC<BranchPickerProps> = ({ target, selected, onChange }) => {
  const [search, setSearch] = useState('');
  const [term] = useDebouncedValue(search.trim(), { wait: 200 });
  const pages = useRefPages(target, term);
  const current = pages.refs('branch').find((each) => each.current);
  const chosen = new Set(selected);

  const sections = [
    { id: 'current', title: 'Current', refs: current ? [current] : [] },
    ...SECTIONS.map(([kind, title]) => ({
      id: kind,
      title,
      refs: pages.refs(kind).filter((each) => !each.current),
    })),
  ].filter((section) => section.refs.length);

  const shown = sections.flatMap((section) => section.refs);

  return (
    <GraphPicker
      label="Branches"
      summary={selected.length ? `Focus · ${selected.length}` : 'All branches'}
      active={selected.length > 0}
      search={search}
      onSearch={setSearch}
      onClear={() => onChange([])}
    >
      <ListBox
        aria-label="Branches to focus on"
        className="run-actions-menu git-picker-list"
        selectionMode="multiple"
        selectionBehavior="toggle"
        // Esc closes the picker; React Aria would clear every pick first.
        escapeKeyBehavior="none"
        selectedKeys={shown.filter((each) => chosen.has(each.name)).map(keyOf)}
        // A focus not in this search's list stays; one shown here follows its checkmark.
        onSelectionChange={(keys) => {
          const picked = new Set(keys === 'all' ? shown.map(keyOf) : [...keys].map(String));
          const listed = new Set(shown.map((each) => each.name));

          onChange([
            ...selected.filter((name) => !listed.has(name)),
            ...shown.filter((each) => picked.has(keyOf(each))).map((each) => each.name),
          ]);
        }}
        renderEmptyState={() => (
          <p className="picker-note">{pages.pending ? 'Reading branches…' : 'Nothing matches.'}</p>
        )}
      >
        {sections.map((section) => (
          <ListBoxSection key={section.id} id={section.id}>
            <Header>{section.title}</Header>
            <Collection items={section.refs.map((each) => ({ ...each, id: keyOf(each) }))}>
              {(each) => <RefOption gitRef={each} head={each.current === true} />}
            </Collection>
          </ListBoxSection>
        ))}
        <ListBoxLoadMoreItem onLoadMore={pages.loadMore} isLoading={pages.loading} />
      </ListBox>
    </GraphPicker>
  );
};
