import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { GitTarget } from '@visor/shared/git';
import { Input } from '@visor/ui/controls';
import { type FC, type RefObject, useEffect, useEffectEvent, useState } from 'react';
import {
  Autocomplete,
  Dialog,
  ListBox,
  ListBoxItem,
  ListBoxLoadMoreItem,
  Popover,
  SearchField,
  Text,
} from 'react-aria-components';

import { graphQuery, statusQuery } from './git-api';

type CommitPickerProps = {
  target: GitTarget;
  triggerRef: RefObject<HTMLElement | null>;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (id: string) => void;
};

/** The branch's commits, newest first, searched by id, message or author, to compare against. */
export const CommitPicker: FC<CommitPickerProps> = ({
  target,
  triggerRef,
  isOpen,
  onOpenChange,
  onPick,
}) => {
  const branch = useQuery(statusQuery(target)).data?.branch;
  const [search, setSearch] = useState('');
  const [term] = useDebouncedValue(search.trim(), { wait: 200 });

  // This branch's own history, without main's newer commits or its upstream's, which the server
  // searches by id, message or author, however far back the match is.
  const filters = {
    ...(branch ? { focus: branch, others: 'hide' as const } : {}),
    ...(term ? { query: term } : {}),
  };

  const commits = useInfiniteQuery({ ...graphQuery(target, filters), enabled: isOpen });
  const pages = commits.data?.pages ?? [];
  const loaded = pages.flatMap((page) => page.rows);
  const found = term ? pages[0]?.search : undefined;
  const rows = found ? found.matches.flatMap(({ row }) => loaded[row] ?? []) : loaded;
  const unread = found?.matches.some(({ row }) => row >= loaded.length) ?? false;

  const more = useEffectEvent(() => {
    if (commits.hasNextPage && !commits.isFetchingNextPage) void commits.fetchNextPage();
  });

  // A match pages deep reads history until its row comes, as the graph's search does.
  useEffect(() => {
    if (unread) more();
  }, [unread, loaded.length]);

  return (
    <Popover
      triggerRef={triggerRef}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      placement="bottom start"
      className="run-actions-popover git-picker"
    >
      <Dialog aria-label="Compare against a commit" className="picker-dialog">
        <Autocomplete inputValue={search} onInputChange={setSearch}>
          <SearchField className="picker-search field-ring" aria-label="Search commits" autoFocus>
            <Input noPasswordManager placeholder="Search by SHA, message or author" />
          </SearchField>
          <ListBox
            aria-label="Commits on this branch"
            className="run-actions-menu git-picker-list"
            onAction={(id) => onPick(String(id))}
            renderEmptyState={() => (
              <p className="picker-note">
                {commits.isPending || unread ? 'Reading commits…' : 'No commit matches.'}
              </p>
            )}
          >
            {rows.map((row) => (
              <ListBoxItem
                key={row.id}
                id={row.id}
                textValue={`${row.id} ${row.subject} ${row.author.name}`}
                className="git-commit-option"
              >
                <span className="mono">{row.short}</span>
                <Text slot="label">{row.subject}</Text>
                <Text slot="description">{row.author.name}</Text>
              </ListBoxItem>
            ))}
            <ListBoxLoadMoreItem
              onLoadMore={
                commits.hasNextPage && !found ? () => void commits.fetchNextPage() : undefined
              }
              isLoading={commits.isFetchingNextPage}
            />
          </ListBox>
        </Autocomplete>
      </Dialog>
    </Popover>
  );
};
