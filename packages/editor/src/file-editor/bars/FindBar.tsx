import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  SearchQuery,
  setSearchQuery,
} from '@codemirror/search';
import type { EditorView } from '@codemirror/view';
import { IconButton, Input } from '@visor/ui/controls';
import {
  CaseSensitive,
  ChevronDown,
  ChevronUp,
  Regex,
  Replace as ReplaceIcon,
  Search,
  WholeWord,
  X,
} from 'lucide-react';
import { type FC, type KeyboardEvent, useState, useSyncExternalStore } from 'react';
import { Button, TextField } from 'react-aria-components';

import { Choice } from '../../finder/GrepFilters';
import { countText, matchCount } from './count';
import { type EditorStateSource, focusOnOpen } from './react-bar';

type FindBarProps = { view: EditorView; source: EditorStateSource };

type QueryPatch = Partial<
  Pick<SearchQuery, 'search' | 'replace' | 'caseSensitive' | 'regexp' | 'wholeWord'>
>;

const close = (view: EditorView) => {
  closeSearchPanel(view);
  view.focus();
};

const useFindBar = ({ view, source }: FindBarProps) => {
  // Read in step with typing, so the fields never fall a key behind CodeMirror.
  const state = useSyncExternalStore(source.subscribe, source.current);
  const query = getSearchQuery(state);
  const [replacing, setReplacing] = useState(query.replace !== '');
  const editable = !state.readOnly;
  const count = countText(query.search ? matchCount(state, query) : undefined);

  const change = (patch: QueryPatch) => {
    const { search, replace, caseSensitive, regexp, wholeWord } = query;

    view.dispatch({
      effects: setSearchQuery.of(
        new SearchQuery({ search, replace, caseSensitive, regexp, wholeWord, ...patch }),
      ),
    });
  };

  const findKeys = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close(view);
    } else if (event.key === 'Enter') {
      event.preventDefault();

      if (event.shiftKey) findPrevious(view);
      else findNext(view);
    }
  };

  const replaceKeys = (event: KeyboardEvent) => {
    if (event.key !== 'Enter') return findKeys(event);

    event.preventDefault();

    if (event.metaKey || event.ctrlKey) replaceAll(view);
    else replaceNext(view);
  };

  return { query, replacing, setReplacing, editable, count, change, findKeys, replaceKeys };
};

type ReplaceBarProps = {
  view: EditorView;
  query: SearchQuery;
  change: (patch: QueryPatch) => void;
  onKeyDown: (event: KeyboardEvent) => void;
};

const ReplaceBar: FC<ReplaceBarProps> = ({ view, query, change, onKeyDown }) => (
  <div className="finder-prompt field-ring">
    <TextField
      className="finder-search"
      aria-label="Replace with"
      value={query.replace}
      onChange={(replace) => change({ replace })}
      onKeyDown={onKeyDown}
    >
      <ReplaceIcon size={17} aria-hidden="true" />
      <Input
        noPasswordManager
        spellCheck={false}
        placeholder={query.regexp ? 'Replace with, $1 for a group' : 'Replace with'}
      />
    </TextField>
    <Button className="button" onPress={() => replaceNext(view)}>
      Replace
    </Button>
    <Button className="button button-primary" onPress={() => replaceAll(view)}>
      Replace all
    </Button>
  </div>
);

type FindOptionsProps = Pick<ReplaceBarProps, 'query' | 'change'>;

const FindOptions: FC<FindOptionsProps> = ({ query, change }) => (
  <>
    <Choice
      label="Match case"
      icon={CaseSensitive}
      isSelected={query.caseSensitive}
      onChange={(caseSensitive) => change({ caseSensitive })}
    />
    <Choice
      label="Whole word"
      icon={WholeWord}
      isSelected={query.wholeWord}
      onChange={(wholeWord) => change({ wholeWord })}
    />
    <Choice
      label="Regex"
      icon={Regex}
      isSelected={query.regexp}
      onChange={(regexp) => change({ regexp })}
    />
  </>
);

/**
 * Find and replace in the open file, drawn as the code finder draws them: a field row, its options
 * as icon toggles, and Replace as one more. It searches the editor's own text through CodeMirror,
 * so unsaved edits are found and replaced too, which the finder's search of saved files can't do.
 */
export const FindBar: FC<FindBarProps> = ({ view, source }) => {
  const { query, replacing, setReplacing, editable, count, change, findKeys, replaceKeys } =
    useFindBar({ view, source });

  return (
    <>
      <div className="finder-prompt field-ring">
        <TextField
          className="finder-search"
          aria-label="Find in file"
          value={query.search}
          onChange={(search) => change({ search })}
          onKeyDown={findKeys}
        >
          <Search size={17} aria-hidden="true" />
          {/* Focused as find opens; CodeMirror focuses the main-field one when ⌘F asks again. */}
          <Input
            noPasswordManager
            ref={focusOnOpen}
            main-field="true"
            spellCheck={false}
            placeholder="Find in file"
          />
        </TextField>
        <span className="finder-count" aria-live="polite">
          {count}
        </span>
        <IconButton label="Previous match" onPress={() => findPrevious(view)}>
          <ChevronUp size={18} />
        </IconButton>
        <IconButton label="Next match" onPress={() => findNext(view)}>
          <ChevronDown size={18} />
        </IconButton>
        <FindOptions query={query} change={change} />
        {editable && (
          <Choice
            label="Replace"
            icon={ReplaceIcon}
            isSelected={replacing}
            onChange={setReplacing}
          />
        )}
        <IconButton label="Close find" onPress={() => close(view)}>
          <X size={18} />
        </IconButton>
      </div>
      {editable && replacing && (
        <ReplaceBar view={view} query={query} change={change} onKeyDown={replaceKeys} />
      )}
    </>
  );
};
