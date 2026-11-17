import { LSPPlugin } from '@codemirror/lsp-client';
import type { EditorView } from '@codemirror/view';

import type { PlaceRow } from '../file-editor/file-opener';
import { NO_SERVER } from '../tab-commands';
import { relativePath } from './file-editor-lsp';
import { requestResult } from './session-client';

type Place = { line: number; character: number };

type Range = { start: Place; end: Place };

/** A symbol in a file, as the server reports it to a client that says it takes the nesting. */
export type DocumentSymbol = {
  name: string;
  kind: number;
  range: Range;
  selectionRange: Range;
  children?: DocumentSymbol[];
};

export type ProjectSymbol = {
  name: string;
  kind: number;
  containerName?: string;
  location: { uri: string; range: Range };
};

type NamedPlace = {
  path: string;
  name: string;
  kind: number;
  container?: string;
  start: Place;
  lineOnly?: boolean;
};

// What the protocol's numbers mean, from 1.
const KINDS = [
  'file',
  'module',
  'namespace',
  'package',
  'class',
  'method',
  'property',
  'field',
  'constructor',
  'enum',
  'interface',
  'function',
  'variable',
  'constant',
  'string',
  'number',
  'boolean',
  'array',
  'object',
  'key',
  'null',
  'enum member',
  'struct',
  'event',
  'operator',
  'type parameter',
];

const MODULE = 2;
const NAMESPACE = 3;
const VARIABLE = 13;
const CONSTANT = 14;

export const placeRow = ({
  path,
  name,
  kind,
  container,
  start,
  lineOnly,
}: NamedPlace): PlaceRow => {
  const line = start.line + 1;
  const column = start.character + 1;
  const before = `${KINDS[kind - 1] ?? 'symbol'} ${container ? `${container}.` : ''}`;

  return {
    id: `${path}:${line}:${column}:${kind}:${name}`,
    path,
    line,
    column,
    lineOnly,
    text: `${before}${name}`,
    ranges: [[before.length, before.length + name.length]],
  };
};

const endsTogether = (a: Range, b: Range) =>
  a.end.line === b.end.line && a.end.character === b.end.character;

// A list of what's in a file, so not its imports, which come as variables that end at their name,
// even with `type` or an `as` before it, nor what's local to a function, which comes as its children, along with anything in
// those.
export const isListed = (
  { kind, range, selectionRange }: DocumentSymbol,
  parent?: DocumentSymbol,
) => {
  if (kind !== VARIABLE && kind !== CONSTANT) return true;

  if (parent && parent.kind !== MODULE && parent.kind !== NAMESPACE) return false;

  return !endsTogether(range, selectionRange);
};

export const fileSymbolRows = (
  symbols: readonly DocumentSymbol[],
  path: string,
  parent?: DocumentSymbol,
  container?: string,
): PlaceRow[] =>
  symbols.flatMap((symbol) => {
    if (!symbol.selectionRange || !isListed(symbol, parent)) return [];

    const { name, kind, selectionRange, children = [] } = symbol;

    const row = placeRow({
      path,
      name,
      kind,
      container,
      start: selectionRange.start,
      lineOnly: true,
    });

    const inside = container ? `${container}.${name}` : name;

    return [row, ...fileSymbolRows(children, path, symbol, inside)];
  });

/**
 * What a project search found, ready for a picker. Anything outside the folder goes here. The
 * picker still has to drop what's in the folder and not listed, like `node_modules`.
 */
export const projectSymbolRows = (symbols: readonly ProjectSymbol[], folder: string) => {
  const rows = symbols.flatMap(({ name, kind, containerName, location }) => {
    const path = relativePath(folder, location.uri);

    return path
      ? [placeRow({ path, name, kind, container: containerName, start: location.range.start })]
      : [];
  });

  return [...new Map(rows.map((row) => [row.id, row])).values()];
};

export const serverAttached = (view: EditorView) => Boolean(LSPPlugin.get(view));

export const requestDocumentSymbols = (plugin: LSPPlugin) => {
  plugin.client.sync();

  return requestResult<unknown, DocumentSymbol[] | null>(
    plugin.client,
    'textDocument/documentSymbol',
    {
      textDocument: { uri: plugin.uri },
    },
  );
};

export const fileSymbols = async (view: EditorView, path: string) => {
  const plugin = LSPPlugin.get(view);

  if (!plugin) return NO_SERVER;

  const { doc } = view.state;

  // oxlint-disable-next-line react-doctor/async-defer-await -- The check is on what the wait changed.
  const found = await requestDocumentSymbols(plugin);

  if (!view.dom.isConnected || view.state.doc !== doc) return undefined;

  return found.ok ? fileSymbolRows(found.value ?? [], path) : found.error.message;
};

/** Searches the project's symbols. Throws what to tell the owner, for the picker to show. */
export const projectSymbols = async (view: EditorView, folder: string, query: string) => {
  const plugin = LSPPlugin.get(view);

  if (!plugin) throw new Error(NO_SERVER);

  plugin.client.sync();

  const found = await requestResult<unknown, ProjectSymbol[] | null>(
    plugin.client,
    'workspace/symbol',
    { query },
  );

  if (!found.ok) throw found.error;

  return projectSymbolRows(found.value ?? [], folder);
};
