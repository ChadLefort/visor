import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { GitAuthor, GitTarget } from '@visor/shared/git';
import { Check } from 'lucide-react';
import { type FC, useState } from 'react';
import { ListBox, ListBoxItem, ListBoxLoadMoreItem, Text } from 'react-aria-components';

import { AuthorAvatar } from './AuthorAvatar';
import { authorsQuery } from './git-api';
import { GraphPicker } from './GraphPicker';

/** An author picked to filter by, by the email the server matches. */
export type PickedAuthor = Pick<GitAuthor, 'name' | 'email' | 'avatar' | 'tone'>;

type AuthorPickerProps = {
  target: GitTarget;
  selected: readonly PickedAuthor[];
  onChange: (authors: PickedAuthor[]) => void;
};

/** Everyone who authored commits here, most first, searched and paged by the server. */
export const AuthorPicker: FC<AuthorPickerProps> = ({ target, selected, onChange }) => {
  const [search, setSearch] = useState('');
  const [term] = useDebouncedValue(search.trim(), { wait: 200 });
  const authors = useInfiniteQuery(authorsQuery(target, term));
  const shown = (authors.data?.pages ?? []).flatMap((page) => page.authors);

  return (
    <GraphPicker
      label="Authors"
      summary={selected.length ? `Authors · ${selected.length}` : 'All authors'}
      active={selected.length > 0}
      search={search}
      onSearch={setSearch}
      onClear={() => onChange([])}
    >
      <ListBox
        aria-label="Authors to show"
        className="run-actions-menu git-picker-list"
        selectionMode="multiple"
        selectionBehavior="toggle"
        // Esc closes the picker; React Aria would clear every pick first.
        escapeKeyBehavior="none"
        selectedKeys={selected.map(({ email }) => email)}
        onSelectionChange={(keys) => {
          const picked = new Set(
            keys === 'all' ? shown.map(({ email }) => email) : [...keys].map(String),
          );

          const listed = new Set(shown.map(({ email }) => email));

          onChange([
            ...selected.filter(({ email }) => !listed.has(email)),
            ...shown
              .filter(({ email }) => picked.has(email))
              .map(({ name, email, avatar, tone }) => ({ name, email, avatar, tone })),
          ]);
        }}
        renderEmptyState={() => (
          <p className="picker-note">
            {authors.isPending ? 'Reading authors…' : 'Nobody matches.'}
          </p>
        )}
      >
        {shown.map((author) => (
          <ListBoxItem
            key={author.email}
            id={author.email}
            textValue={author.name}
            className="git-author-option"
          >
            {({ isSelected }) => (
              <>
                <AuthorAvatar author={author} size={20} />
                <Text slot="label">{author.name}</Text>
                <Text slot="description">{author.email}</Text>
                <span className="filter-chip-count">{author.commits}</span>
                <span className="filter-option-check" aria-hidden="true">
                  {isSelected && <Check size={16} />}
                </span>
              </>
            )}
          </ListBoxItem>
        ))}
        <ListBoxLoadMoreItem
          onLoadMore={authors.hasNextPage ? () => void authors.fetchNextPage() : undefined}
          isLoading={authors.isFetchingNextPage}
        />
      </ListBox>
    </GraphPicker>
  );
};
