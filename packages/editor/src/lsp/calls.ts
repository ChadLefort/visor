import { LSPPlugin } from '@codemirror/lsp-client';
import type { EditorView } from '@codemirror/view';
import * as z from 'zod/mini';

import type { PlaceRow } from '../file-editor/file-opener';
import { relativePath } from './file-editor-lsp';
import { NO_SERVER } from './language';
import { stillAt } from './position';
import { requestResult } from './session-client';
import { placeRow } from './symbols';

const PlaceSchema = z.object({ line: z.number(), character: z.number() });

const RangeSchema = z.object({ start: PlaceSchema, end: PlaceSchema });

const CallItemSchema = z.looseObject({
  name: z.string(),
  kind: z.number(),
  uri: z.string(),
  range: RangeSchema,
  selectionRange: RangeSchema,
});

export type CallItem = z.output<typeof CallItemSchema>;

export type CallDirection = 'incoming' | 'outgoing';

const IncomingCallsSchema = z.array(
  z.object({ from: CallItemSchema, fromRanges: z.array(RangeSchema) }),
);

const OutgoingCallsSchema = z.array(z.object({ to: CallItemSchema }));

const NO_FUNCTION = 'No function here';

const MODULE = 2;

// A call outside any function comes from the file itself, which the server names by its whole path.
const callerName = ({ kind, name }: CallItem) => (kind === MODULE ? 'top level' : name);

const incomingRows = (calls: z.output<typeof IncomingCallsSchema>, directory: string) =>
  calls.flatMap(({ from, fromRanges }) => {
    const path = relativePath(directory, from.uri);

    if (!path) return [];

    return fromRanges.map(({ start }) =>
      placeRow({ path, name: callerName(from), kind: from.kind, start }),
    );
  });

const outgoingRows = (calls: z.output<typeof OutgoingCallsSchema>, directory: string) =>
  calls.flatMap(({ to }) => {
    const path = relativePath(directory, to.uri);

    return path
      ? [placeRow({ path, name: to.name, kind: to.kind, start: to.selectionRange.start })]
      : [];
  });

const distinct = (rows: PlaceRow[]) => [...new Map(rows.map((row) => [row.id, row])).values()];

export const callRows = (found: unknown[], directory: string, direction: CallDirection) =>
  distinct(
    direction === 'incoming'
      ? incomingRows(IncomingCallsSchema.parse(found), directory)
      : outgoingRows(OutgoingCallsSchema.parse(found), directory),
  );

export const callItemHere = async (view: EditorView, directory: string) => {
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

  return relativePath(directory, item.uri) ? item : `${item.name} isn’t in this project`;
};

export const findCalls = async (
  view: EditorView,
  directory: string,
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

  return callRows(found.value ?? [], directory, direction);
};
