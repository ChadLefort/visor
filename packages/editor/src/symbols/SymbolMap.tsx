import { Button, Input } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight, Search } from 'lucide-react';
import {
  type CSSProperties,
  type FC,
  type Key,
  type RefObject,
  useDeferredValue,
  useEffect,
  useRef,
  useState,
} from 'react';
import { TextField, Tree, TreeItem, TreeItemContent } from 'react-aria-components';

import { TreeResize } from '../code-view/TreeResize';
import { SYMBOL_MAP_WIDTH, useEditorLayout } from '../layout';
import { NO_SERVER } from '../lsp/language';
import { useSymbolKeys } from './map-keys';
import { askOutlineAgain, type OutlineFile, showingSymbolPanel, useOutline } from './outline-feed';
import { SymbolIcon } from './SymbolIcon';
import { filterSymbols, firstMatch, matchIn, parentIds, type SymbolNode } from './tree';
import './assets/symbols.css';

// It's on the right, so it grows as the handle goes left.
const WIDTH = {
  label: 'Resize symbols',
  ...SYMBOL_MAP_WIDTH,
  axis: 'x',
  perPixel: () => -1,
} as const;

const Marked: FC<{ name: string; query: string }> = ({ name, query }) => {
  const match = matchIn(name, query);

  if (!match) return name;

  return (
    <>
      {name.slice(0, match.start)}
      <mark>{name.slice(match.start, match.end)}</mark>
      {name.slice(match.end)}
    </>
  );
};

type SymbolRowProps = {
  symbol: SymbolNode;
  activeId?: string;
  query: string;
  go: (symbol: SymbolNode) => void;
};

const SymbolRow: FC<SymbolRowProps> = ({ symbol, activeId, query, go }) => (
  <TreeItem
    id={symbol.id}
    textValue={symbol.name}
    className="symbol-row"
    {...{ [VIM.item]: true }}
    data-active={symbol.id === activeId || undefined}
    onAction={() => go(symbol)}
  >
    <TreeItemContent>
      {({ hasChildItems }) => (
        <>
          {hasChildItems ? (
            <Button slot="chevron" className="symbol-chevron">
              <ChevronRight size={14} aria-hidden="true" />
            </Button>
          ) : (
            <span className="symbol-chevron" />
          )}
          <SymbolIcon kind={symbol.kind} />
          <span className="symbol-name">
            <Marked name={symbol.name} query={query} />
          </span>
          <span className="symbol-line">{symbol.line}</span>
        </>
      )}
    </TreeItemContent>
    {symbol.children.map((child) => (
      <SymbolRow key={child.id} symbol={child} activeId={activeId} query={query} go={go} />
    ))}
  </TreeItem>
);

// The nearest row that's showing: what the cursor's in may be inside one that's closed.
const activeRowId = (trail: readonly SymbolNode[], collapsed: ReadonlySet<string>) =>
  (trail.find(({ id }) => collapsed.has(id)) ?? trail.at(-1))?.id;

// Follows the cursor, unless the owner's moving around the list themselves. A frame on, once the
// tree has drawn it.
const useFollowCursor = (
  list: RefObject<HTMLDivElement | null>,
  activeId: string | undefined,
  query: string,
) => {
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (list.current?.closest('[data-symbol-panel]')?.contains(document.activeElement)) return;

      list.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' });
    });

    return () => cancelAnimationFrame(frame);
  }, [list, activeId, query]);
};

type SymbolRowsProps = {
  file: OutlineFile;
  symbols: readonly SymbolNode[];
  trail: readonly SymbolNode[];
};

const useSymbolRows = ({ file, symbols, trail }: SymbolRowsProps) => {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const shown = filterSymbols(symbols, query);
  const parents = parentIds(shown);

  return {
    query,
    setQuery,
    shown,
    // Crossing into another symbol draws the rows again, which typing shouldn't wait for.
    activeId: useDeferredValue(activeRowId(trail, collapsed)),
    expanded: query.trim() ? parents : parents.filter((id) => !collapsed.has(id)),
    setExpanded: (keys: ReadonlySet<Key>) =>
      setCollapsed(new Set(parentIds(symbols).filter((id) => !keys.has(id)))),
    // Back to the whole list, for it to show where that landed.
    go: (symbol: SymbolNode) => {
      setQuery('');
      file.go(symbol);
    },
  };
};

// Keyed by file, so what's closed and filtered belongs to the file it was done in.
const SymbolRows: FC<SymbolRowsProps> = (props) => {
  const { query, setQuery, shown, activeId, expanded, setExpanded, go } = useSymbolRows(props);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const onKeyDownCapture = useSymbolKeys({
    query,
    setQuery,
    goFirst: () => {
      const first = firstMatch(shown, query);

      if (first) go(first);
    },
    leave: props.file.focus,
    field,
    list,
  });

  useFollowCursor(list, activeId, query);

  return (
    <div className="symbol-rows" onKeyDownCapture={onKeyDownCapture}>
      <TextField
        className="search-field symbol-filter"
        aria-label="Filter symbols"
        value={query}
        onChange={setQuery}
      >
        <Search size={15} aria-hidden="true" />
        <Input noPasswordManager ref={field} spellCheck={false} placeholder="Filter symbols" />
      </TextField>
      <div ref={list} className="symbol-tree-scroll">
        <Tree
          className="symbol-tree"
          aria-label="Symbols in this file"
          {...{ [VIM.list]: true }}
          expandedKeys={expanded}
          onExpandedChange={setExpanded}
          renderEmptyState={() => <p className="symbol-note">No matches.</p>}
        >
          {shown.map((symbol) => (
            <SymbolRow key={symbol.id} symbol={symbol} activeId={activeId} query={query} go={go} />
          ))}
        </Tree>
      </div>
    </div>
  );
};

type Outline = ReturnType<typeof useOutline>;

const noteFor = ({ file, status, symbols }: Outline) => {
  if (!file) return 'No symbols to show';

  switch (status) {
    case 'no-server':
      return NO_SERVER;
    case 'no-answer':
      return 'The language server didn’t answer';
    case 'stopped':
      return 'The language server stopped';
    case 'waiting':
      return 'Finding symbols…';
    default:
      return symbols.length ? undefined : 'No symbols in this file';
  }
};

type PanelNoteProps = { outline: Outline; note: string };

const PanelNote: FC<PanelNoteProps> = ({ outline: { file, status }, note }) => (
  <p className="symbol-note" role="status" data-waiting={status === 'waiting' || undefined}>
    {note}
    {file && (status === 'no-answer' || status === 'stopped') && (
      <Button
        className="button button-quiet"
        onPress={() => void file.startServer().then(askOutlineAgain)}
      >
        Try again
      </Button>
    )}
  </p>
);

type SymbolPanelProps = { style: CSSProperties; ref?: RefObject<HTMLElement | null> };

const SymbolPanel: FC<SymbolPanelProps> = ({ style, ref }) => {
  const outline = useOutline();
  const { file, symbols, trail } = outline;
  const note = noteFor(outline);

  useEffect(showingSymbolPanel, []);

  // Showing this is asking for the server, which with editing off doesn't start until something does.
  useEffect(() => {
    void file?.startServer();
  }, [file]);

  return (
    <aside ref={ref} className="symbol-panel" aria-label="Symbols" style={style} data-symbol-panel>
      {note && <PanelNote outline={outline} note={note} />}
      {file && symbols.length > 0 && (
        <SymbolRows key={file.path} file={file} symbols={symbols} trail={trail} />
      )}
    </aside>
  );
};

type SymbolMapProps = {
  /** The panel, which slides as the view shows or hides it. */
  panel?: RefObject<HTMLElement | null>;
};

/** The file's symbols beside the code, with its own handle. It's only here while it's showing. */
export const SymbolMap: FC<SymbolMapProps> = ({ panel }) => {
  // Saved when a drag ends, and followed from other windows the rest of the time.
  const { symbolMapWidth: saved, saveSymbolMapWidth } = useEditorLayout();
  const [dragged, setDragged] = useState<number>();
  const width = dragged ?? saved;

  return (
    <>
      <TreeResize
        width={width}
        onResize={setDragged}
        onResizeEnd={() => {
          saveSymbolMapWidth(width);
          setDragged(undefined);
        }}
        divider={WIDTH}
      />
      <SymbolPanel ref={panel} style={{ '--symbol-map-width': `${width}px` } as CSSProperties} />
    </>
  );
};
