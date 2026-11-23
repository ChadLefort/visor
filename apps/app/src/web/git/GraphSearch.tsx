import type { GitGraphRow } from '@visor/shared/git';
import { IconButton, Input } from '@visor/ui/controls';
import { ChevronDown, ChevronUp, Search } from 'lucide-react';
import type { FC } from 'react';
import { SearchField } from 'react-aria-components';

import type { GraphSearchState } from './graph-search';

type GraphSearchProps = { search: GraphSearchState; onOpen: (row: GitGraphRow) => void };

/** One field for an id, a message or an author, with the match count; up and down step, Enter opens. */
export const GraphSearch: FC<GraphSearchProps> = ({ search, onOpen }) => {
  const { text, total, index, jump } = search;
  const shown = text.trim() && !search.searching;

  return (
    <div className="git-graph-search">
      <SearchField
        className="search-field search-field-inline"
        aria-label="Search commits"
        value={text}
        onChange={search.setText}
        onSubmit={() => {
          const row = search.row(jump?.id);

          if (row) onOpen(row);
        }}
      >
        <Search size={17} aria-hidden="true" />
        <Input
          noPasswordManager
          placeholder="Search by SHA, message or author"
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;

            event.preventDefault();
            search.move(event.key === 'ArrowDown' ? 1 : -1);
          }}
        />
      </SearchField>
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
    </div>
  );
};
