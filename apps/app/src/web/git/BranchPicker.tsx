import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { GitTarget } from '@visor/shared/git';
import { Button, Input } from '@visor/ui/controls';
import { ChevronDown } from 'lucide-react';
import { type FC, useState } from 'react';
import {
  Collection,
  Dialog,
  DialogTrigger,
  ListBox,
  ListBoxItem,
  ListBoxLoadMoreItem,
  Popover,
  SearchField,
} from 'react-aria-components';

import { refsQuery } from './git-api';

type BranchPickerProps = {
  target: GitTarget;
  selected: string[];
  onChange: (refs: string[]) => void;
};

/** Every branch, searched and paged by the server, to pick which the graph draws. */
export const BranchPicker: FC<BranchPickerProps> = ({ target, selected, onChange }) => {
  const [search, setSearch] = useState('');
  const [term] = useDebouncedValue(search.trim(), { wait: 200 });
  const refs = useInfiniteQuery(refsQuery(target, 'branch', term));
  const items = (refs.data?.pages ?? []).flatMap((page) => page.refs);

  return (
    <DialogTrigger>
      <Button className="button git-chip">
        {selected.length ? `${selected.length} branches` : 'All branches'}
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      <Popover className="popover git-branch-picker" placement="bottom start">
        <Dialog aria-label="Branches to draw">
          <SearchField aria-label="Find a branch" value={search} onChange={setSearch} autoFocus>
            <Input placeholder="Find a branch" />
          </SearchField>
          <ListBox
            aria-label="Branches"
            selectionMode="multiple"
            selectedKeys={selected}
            onSelectionChange={(keys) => onChange(keys === 'all' ? [] : [...keys].map(String))}
            renderEmptyState={() => (refs.isPending ? 'Reading branches…' : 'No branch matches')}
          >
            <Collection items={items.map((ref) => ({ id: ref.name, ref }))}>
              {({ ref }) => (
                <ListBoxItem textValue={ref.name} className="git-branch-option mono">
                  {ref.name}
                </ListBoxItem>
              )}
            </Collection>
            <ListBoxLoadMoreItem
              onLoadMore={refs.hasNextPage ? () => void refs.fetchNextPage() : undefined}
              isLoading={refs.isFetchingNextPage}
            />
          </ListBox>
          {selected.length > 0 && (
            <Button className="button button-quiet" onPress={() => onChange([])}>
              Show all branches
            </Button>
          )}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
};
