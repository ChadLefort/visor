import type { FileTree } from '@pierre/trees';
import { Button, Input } from '@visor/ui/controls';
import { Search, X } from 'lucide-react';
import type { FC, KeyboardEvent, RefObject } from 'react';
import { SearchField } from 'react-aria-components';

import { plainPath } from './paths';
import { focusRow } from './rows';

type TreeFilterProps = {
  model: FileTree;
  query: string;
  /** What holds the tree, which gets the keys back. */
  holder: RefObject<HTMLElement | null>;
  onOpen: (path: string) => void;
};

/** The tree's search, as a field of the app's own. `/` opens it, and it only ever filters the tree. */
export const TreeFilter: FC<TreeFilterProps> = ({ model, query, holder, onOpen }) => {
  const close = () => {
    model.closeSearch();
    focusRow(holder.current);
  };

  const enter = () => {
    const focused = model.getFocusedItem();

    if (!focused || focused.isDirectory()) close();
    else {
      model.closeSearch();
      onOpen(plainPath(focused.getPath()));
    }
  };

  const keys: Record<string, () => void> = {
    Escape: close,
    Enter: enter,
    ArrowDown: () => model.focusNextSearchMatch(),
    ArrowUp: () => model.focusPreviousSearchMatch(),
  };

  // First, since a search field would otherwise answer Esc by only clearing itself.
  const onKeyDownCapture = (event: KeyboardEvent) => {
    const answer = keys[event.key];

    if (!answer) return;

    event.preventDefault();
    event.stopPropagation();
    answer();
  };

  return (
    <div className="code-tree-filter" onKeyDownCapture={onKeyDownCapture}>
      <SearchField
        className="search-field"
        aria-label="Filter files"
        value={query}
        onChange={(value) => model.setSearch(value)}
      >
        <Search size={15} aria-hidden="true" />
        <Input noPasswordManager autoFocus spellCheck={false} placeholder="Filter files" />
        <Button slot="clear" className="icon-button" aria-label="Clear filter">
          <X size={14} aria-hidden="true" />
        </Button>
      </SearchField>
    </div>
  );
};
