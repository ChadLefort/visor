import type { GitGraphRow } from '@visor/shared/git/git';
import { IconButton } from '@visor/ui/controls/controls';
import { isEditable } from '@visor/ui/vim/keys';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { FC } from 'react';

import { PageSearch } from '~/web/shared/filters/PageSearch';

import type { GraphSearchState } from './graph-search';

type GraphSearchProps = { search: GraphSearchState; onOpen: (row: GitGraphRow) => void };

export const GraphSearch: FC<GraphSearchProps> = ({ search, onOpen }) => {
  const { text, total, index, jump } = search;
  const shown = text.trim() && !search.searching;

  return (
    <div
      className="git-graph-search"
      role="group"
      aria-label="Search commits"
      onKeyDown={(event) => {
        if (!isEditable(event.target)) return;

        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;

        event.preventDefault();
        search.move(event.key === 'ArrowDown' ? 1 : -1);
      }}
    >
      {shown && (
        <>
          <span className="git-search-count" role="status">
            {total ? `${index + 1} of ${total}` : 'No matches'}
          </span>
          <IconButton label="Previous match" isDisabled={!total} onPress={() => search.move(-1)}>
            <ChevronUp size={16} aria-hidden="true" />
          </IconButton>
          <IconButton label="Next match" isDisabled={!total} onPress={() => search.move(1)}>
            <ChevronDown size={16} aria-hidden="true" />
          </IconButton>
        </>
      )}
      <PageSearch
        label="Search commits"
        placeholder="Search by SHA, message or author"
        value={text}
        onChange={search.setText}
        onSubmit={() => {
          const row = search.row(jump?.id);

          if (row) onOpen(row);
        }}
      />
    </div>
  );
};
