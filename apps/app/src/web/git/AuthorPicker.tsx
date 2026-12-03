import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { GitAuthorPerson, GitTarget } from '@visor/shared/git/git';
import { Check } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { ListBox, ListBoxItem, ListBoxLoadMoreItem, Text } from 'react-aria-components';

import { AuthorAvatar } from './AuthorAvatar';
import { authorsQuery } from './git-api';
import { GraphPicker } from './GraphPicker';
import { mergePicked } from './picker-selection';

type AuthorPickerProps = {
  target: GitTarget;
  selected: readonly GitAuthorPerson[];
  onChange: (authors: GitAuthorPerson[]) => void;
};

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
        onSelectionChange={(keys) =>
          onChange(
            mergePicked(keys, selected, shown, {
              key: ({ email }) => email,
              value: (author) => author,
              same: ({ email }) => email,
            }),
          )
        }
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
