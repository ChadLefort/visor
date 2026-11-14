/* oxlint-disable react-doctor/only-export-components -- The finder mode ids sit beside the finder. */
import { useQuery } from '@tanstack/react-query';
import type { CodeFolder, CodeSearch } from '@visor/shared/code/code';
import { errorText } from '@visor/ui/api';
import { useCommands } from '@visor/ui/commands/registry';
import { usePickerKeys } from '@visor/ui/vim/usePickerKeys';
import { FileSearch, Replace, TextSearch } from 'lucide-react';
import { type ComponentType, type FC, type Key, type RefObject, useRef, useState } from 'react';
import { Autocomplete } from 'react-aria-components';
import { useStore } from 'zustand';

import { CodeFile } from '../browser/CodeFile';
import { useEditorHost } from '../host';
import { codeSearchOptions } from '../queries';
import { editorSettings } from '../settings/store';
import {
  FinderControls,
  FinderKeys,
  FinderOverlay,
  FinderPrompt,
  type GrepMode,
  type Picker,
} from './FinderParts';
import { FinderResults, type Row, toRows } from './FinderResults';
import { type GrepChoices, GrepFilters, grepKeys, useKeepFieldFocus } from './GrepFilters';
import { renderReplaceRow, ReplaceBar, ReplaceChoices } from './ReplaceParts';
import { useReplace } from './useReplace';
import './assets/finder.css';

export const FIND_FILES = 'find-files';
export const SEARCH_CODE = 'search-code';
const REPLACE_CODE = 'replace-code';

const emptyText = (picker: Picker, query: string, pending: boolean, result?: CodeSearch) => {
  if (pending) return 'Searching…';

  if (picker === 'grep' && !query.trim()) return 'Type to search file contents.';

  if (result?.mode === 'grep' && result.stoppedEarly) return 'Stopped early, narrow the search.';

  return 'No matches.';
};

const searchError = (error: unknown, result?: CodeSearch, replacing?: boolean) => {
  if (error) return errorText(error);

  if (result?.mode !== 'grep') return undefined;

  if (result.error) return 'Invalid regex, so it was searched as plain text.';

  // With no matches the empty state says it stopped early instead, and replacing says what that means.
  if (result.stoppedEarly && result.lines.length && !replacing)
    return 'Stopped early, so there may be more matches.';
};

export type FinderControlProps = {
  picker: Picker;
  onPicker: (picker: Picker) => void;
  grep: GrepMode;
  onGrep: (mode: GrepMode) => void;
  choices: GrepChoices;
  onChoices: (choices: GrepChoices) => void;
  /** Whether the Replace field is showing, which needs editing on. */
  replacing: boolean;
  onReplacing: (replacing: boolean) => void;
  canReplace: boolean;
  onClose: () => void;
};

type FinderProps = FinderControlProps & {
  /** The folder the owner is in, and the others to pick from. */
  folder: string | undefined;
  folders: CodeFolder[] | undefined;
  openCode: (folder: string, file?: string, line?: number) => void;
};

const searchFilters = ({
  picker,
  grep,
  choices,
  replacing,
}: Pick<FinderProps, 'picker' | 'grep' | 'choices' | 'replacing'>) => {
  if (picker === 'files') return {};

  // Fuzzy has no exact text, so how a match compares doesn't apply to it.
  if (grep === 'fuzzy') return choices.paths ? { paths: choices.paths } : {};

  return { ...choices, ...(replacing ? { many: true } : {}) };
};

const useFinder = (options: FinderProps) => {
  const { navigation } = useEditorHost();
  const { picker, onPicker, grep, replacing, onClose, folders, openCode } = options;
  const [chosen, setChosen] = useState<string>();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Key>();
  const folder = chosen ?? options.folder;

  const results = useQuery({
    ...codeSearchOptions(
      folder ?? '',
      picker === 'files' ? 'files' : grep,
      query,
      searchFilters(options),
    ),
    enabled: Boolean(folder),
  });

  const replace = useReplace({
    folder,
    query,
    mode: grep,
    filters: options.choices,
    search: replacing ? results.data : undefined,
    searching: results.isFetching,
  });

  const rows: Row[] = replacing ? replace.rows : toRows(results.data);

  return {
    folder,
    folders,
    query,
    results,
    rows,
    replace,
    active: rows.find((row) => row.id === selected) ?? rows[0],
    setSelected,
    choosePicker: (next: Picker) => {
      setSelected(undefined);
      onPicker(next);
    },
    chooseFolder: (next: string) => {
      setChosen(next);
      setSelected(undefined);
    },
    changeQuery: (value: string) => {
      setQuery(value);
      setSelected(undefined);
    },
    open: (row: Row) => {
      onClose();

      // In Code it goes to the pane with the keys, and from anywhere else to Code.
      const opened = navigation.openFile(row.path, row.line);

      if (folder && !opened) openCode(folder, row.path, row.line);
    },
  };
};

type Finding = ReturnType<typeof useFinder>;

// The keys and fields that act on the results, wherever in the finder focus is.
const useFinderFields = (props: FinderProps, { active, replace }: Finding) => {
  const { picker, grep, choices, onChoices, replacing, onClose } = props;
  const preview = useRef<HTMLDivElement>(null);
  const [searchInput, setSearchInput] = useState<HTMLInputElement | null>(null);
  const results = () => searchInput;

  const onScroll = (direction: 1 | -1) => {
    const code = preview.current?.querySelector('[data-code-preview]');

    code?.scrollBy({ top: (direction * code.clientHeight) / 2 });
  };

  const extras = grepKeys({
    grep: picker === 'grep' ? grep : undefined,
    choices,
    onChoices,
    replace: replacing ? replace : undefined,
    active,
    results,
  });

  return {
    preview,
    setSearchInput,
    keys: usePickerKeys({ onClose, onScroll, extras }),
    shared: { results, onClose, onScroll, extras },
  };
};

type FinderBodyProps = {
  finder: Finding;
  preview: RefObject<HTMLDivElement | null>;
  picker: Picker;
  replacing: boolean;
};

// The results beside the highlighted result's file.
const FinderBody: FC<FinderBodyProps> = ({ finder, preview, picker, replacing }) => {
  const { folder, query, results, rows, active, replace } = finder;
  const body = useKeepFieldFocus();

  return (
    <div ref={body} className="finder-body">
      <ReplaceChoices replace={replace}>
        <FinderResults
          rows={rows}
          active={active}
          error={searchError(results.error, results.data, replacing)}
          empty={emptyText(picker, query, !folder || results.isFetching, results.data)}
          renderRow={replacing ? renderReplaceRow : undefined}
          busy={results.isFetching}
          onSelect={finder.setSelected}
          onOpen={finder.open}
        />
      </ReplaceChoices>
      <div ref={preview} className="finder-preview">
        {active && folder && (
          <>
            <span className="finder-preview-path">
              {active.path}
              {active.line ? `:${active.line}` : ''}
            </span>
            <CodeFile folder={folder} path={active.path} line={active.line} />
          </>
        )}
      </div>
    </div>
  );
};

export const Finder: FC<FinderProps> = (props) => {
  const { picker, grep, onGrep, choices, onChoices, replacing, onReplacing, canReplace } = props;
  const finder = useFinder(props);
  const { preview, setSearchInput, keys, shared } = useFinderFields(props, finder);
  const { results, rows, replace } = finder;
  const total = results.data?.mode === 'files' ? ` / ${results.data.total}` : '';

  return (
    <>
      <FinderControls
        picker={picker}
        onPicker={finder.choosePicker}
        grep={grep}
        onGrep={onGrep}
        folder={finder.folder}
        folders={finder.folders}
        onFolder={finder.chooseFolder}
        fuzzyOff={replacing}
      >
        <GrepFilters
          grep={grep}
          choices={choices}
          onChoices={onChoices}
          replacing={replacing}
          onReplacing={canReplace ? onReplacing : undefined}
          {...shared}
        />
      </FinderControls>
      <Autocomplete inputValue={finder.query} onInputChange={finder.changeQuery}>
        <FinderPrompt
          label={picker === 'files' ? 'Find files' : 'Search file contents'}
          placeholder={
            picker === 'files' ? 'Fuzzy path, like difbrowser or app.ts:42' : 'Text to find'
          }
          count={`${replacing ? replace.total : rows.length}${total}`}
          mode={keys.mode}
          inputRef={setSearchInput}
          onKeyDownCapture={keys.onKeyDownCapture}
        />
        {replacing && <ReplaceBar replace={replace} regex={grep === 'regex'} {...shared} />}
        <FinderBody finder={finder} preview={preview} picker={picker} replacing={replacing} />
      </Autocomplete>
      <FinderKeys vim={Boolean(keys.mode)} replacing={replacing} />
    </>
  );
};

type CodeFinderProps = {
  /** `Finder`, given where the owner is. It only mounts, and asks, once the finder opens. */
  Finder: ComponentType<FinderControlProps>;
};

/** FFF's fuzzy file finder and live grep. */
export const CodeFinder: FC<CodeFinderProps> = ({ Finder: OpenFinder }) => {
  const [picker, setPicker] = useState<Picker>();
  const [grep, setGrep] = useState<GrepMode>('plain');
  const [choices, setChoices] = useState<GrepChoices>({});
  const [wantsReplace, setWantsReplace] = useState(false);
  const canReplace = useStore(editorSettings, ({ inApp }) => inApp);
  const replacing = canReplace && wantsReplace;
  // The other picker's shortcut switches to it; the same one closes the finder.
  const toggle = (next: Picker) => setPicker(picker === next ? undefined : next);

  const chooseReplacing = (next: boolean) => {
    setWantsReplace(next);

    if (next && grep === 'fuzzy') setGrep('plain');
  };

  useCommands([
    {
      id: FIND_FILES,
      label: 'Find files',
      icon: FileSearch,
      keys: 'app.find-files',
      run: () => toggle('files'),
    },
    {
      id: SEARCH_CODE,
      label: 'Search code',
      icon: TextSearch,
      keys: 'app.search-code',
      run: () => {
        if (picker !== 'grep') setWantsReplace(false);

        toggle('grep');
      },
    },
    // With editing off, finding is all there is.
    ...(canReplace
      ? [
          {
            id: REPLACE_CODE,
            label: 'Replace in files',
            icon: Replace,
            keys: 'app.replace-code' as const,
            run: () => {
              chooseReplacing(true);
              setPicker(picker === 'grep' && replacing ? undefined : 'grep');
            },
          },
        ]
      : []),
  ]);

  return (
    <FinderOverlay
      label={picker === 'grep' ? 'Search code' : 'Find files'}
      className="finder"
      isOpen={Boolean(picker)}
      onClose={() => setPicker(undefined)}
    >
      {picker && (
        <OpenFinder
          picker={picker}
          onPicker={setPicker}
          grep={grep}
          onGrep={setGrep}
          choices={choices}
          onChoices={setChoices}
          replacing={replacing && picker === 'grep'}
          onReplacing={chooseReplacing}
          canReplace={canReplace}
          onClose={() => setPicker(undefined)}
        />
      )}
    </FinderOverlay>
  );
};
