import { LSPPlugin } from '@codemirror/lsp-client';
import type { EditorView } from '@codemirror/view';

import type { PlaceRow } from '../file-editor/file-opener';
import { relativePath, stillAt } from './file-editor-lsp';
import { requestResult } from './session-client';
import { placeRow } from './symbols';

type Place = { line: number; character: number };

type Range = { start: Place; end: Place };

/** A function as the server names it, which is handed back to it to ask about its calls. */
export type CallItem = {
  name: string;
  kind: number;
  uri: string;
  range: Range;
  selectionRange: Range;
};

export type CallDirection = 'incoming' | 'outgoing';

type IncomingCall = { from: CallItem; fromRanges: Range[] };

type OutgoingCall = { to: CallItem; fromRanges: Range[] };

const NO_SERVER = 'No language server for this file';
const NO_FUNCTION = 'No function here';

const MODULE = 2;

// A call outside any function comes from the file itself, which the server names by its whole path.
const callerName = ({ kind, name }: CallItem) => (kind === MODULE ? 'top level' : name);

const incomingRows = (calls: readonly IncomingCall[], folder: string) =>
  calls.flatMap(({ from, fromRanges }) => {
    const path = relativePath(folder, from.uri);

    if (!path) return [];

    return fromRanges.map(({ start }) =>
      placeRow({ path, name: callerName(from), kind: from.kind, start }),
    );
  });

const outgoingRows = (calls: readonly OutgoingCall[], folder: string) =>
  calls.flatMap(({ to }) => {
    const path = relativePath(folder, to.uri);

    return path
      ? [placeRow({ path, name: to.name, kind: to.kind, start: to.selectionRange.start })]
      : [];
  });

const distinct = (rows: PlaceRow[]) => [...new Map(rows.map((row) => [row.id, row])).values()];

export const callRows = (found: unknown[], folder: string, direction: CallDirection) =>
  distinct(
    direction === 'incoming'
      ? incomingRows(found as IncomingCall[], folder)
      : outgoingRows(found as OutgoingCall[], folder),
  );

/**
 * The function under the cursor, or what to tell the owner instead. Nothing if the cursor's since
 * moved on. One the project doesn't have, like `console.log`, is as far as this goes: what's outside
 * the Code view can't be asked about.
 */
export const callItemHere = async (view: EditorView, folder: string) => {
  const plugin = LSPPlugin.get(view);

  if (!plugin) return NO_SERVER;

  const { doc } = view.state;
  const pos = view.state.selection.main.head;

  plugin.client.sync();

  const found = await requestResult<unknown, CallItem[] | null>(
    plugin.client,
    'textDocument/prepareCallHierarchy',
    {
      textDocument: { uri: plugin.uri },
      position: plugin.toPosition(pos),
    },
  );

  if (!stillAt(view, doc, pos)) return undefined;

  if (!found.ok) return found.error.message;

  const [item] = found.value ?? [];

  if (!item) return NO_FUNCTION;

  return relativePath(folder, item.uri) ? item : `${item.name} isn’t in this project`;
};

/** What calls it or what it calls. Throws what to tell the owner, for the picker to show. */
export const findCalls = async (
  view: EditorView,
  folder: string,
  item: CallItem,
  direction: CallDirection,
) => {
  const plugin = LSPPlugin.get(view);

  if (!plugin) throw new Error(NO_SERVER);

  plugin.client.sync();

  const found = await requestResult<unknown, unknown[] | null>(
    plugin.client,
    `callHierarchy/${direction}Calls`,
    { item },
  );

  if (!found.ok) throw found.error;

  return callRows(found.value ?? [], folder, direction);
};
