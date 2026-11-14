import { type Diagnostic, forEachDiagnostic, setDiagnostics } from '@codemirror/lint';
import { type LSPClient, LSPPlugin } from '@codemirror/lsp-client';
import type { EditorState, Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

import { offsetOf } from './position';

type Place = { line: number; character: number };

export type ServerDiagnostic = {
  range: { start: Place; end: Place };
  severity?: number;
  code?: string | number;
  source?: string;
  message: string;
};

const SEVERITIES = ['error', 'error', 'warning', 'info', 'hint'] as const;

const labelOf = ({ source, code }: ServerDiagnostic) => {
  if (code === undefined) return source;

  if (typeof code === 'number' && source === 'ts') return `TS${code}`;

  return source ? `${source} ${code}` : `${code}`;
};

/** What's reported, as the editor marks it. Its positions may be behind the document. */
export const toDiagnostics = (doc: Text, items: readonly ServerDiagnostic[]): Diagnostic[] =>
  items.map((item) => {
    const label = labelOf(item);

    return {
      from: offsetOf(doc, item.range.start),
      to: offsetOf(doc, item.range.end),
      severity: SEVERITIES[item.severity ?? 1] ?? 'error',
      message: label ? `${label}: ${item.message}` : item.message,
    };
  });

export const providerDiagnostics = (client: LSPClient, items: readonly ServerDiagnostic[]) =>
  'provider' in client && client.provider === 'typescript'
    ? items.map((item) =>
        !item.source && typeof item.code === 'number' ? { ...item, source: 'ts' } : item,
      )
    : items;

type Channel = 'pull' | 'push' | 'lint';

// Each only replaces its own marks. Rust's server does both, with cargo's errors arriving by themselves.
const channels = new WeakMap<Diagnostic, Channel>();

export const withChannel = (
  state: EditorState,
  channel: Channel,
  items: readonly Diagnostic[],
): Diagnostic[] => {
  const kept: Diagnostic[] = [];

  forEachDiagnostic(state, (diagnostic, from, to) => {
    const owner = channels.get(diagnostic);

    if (owner === channel) return;

    const moved = { ...diagnostic, from, to };

    if (owner) channels.set(moved, owner);

    kept.push(moved);
  });

  for (const item of items) channels.set(item, channel);

  return [...kept, ...items];
};

export const setChannel = (view: EditorView, channel: Channel, items: readonly Diagnostic[]) =>
  view.dispatch(setDiagnostics(view.state, withChannel(view.state, channel, items)));

// What was last said about each file, in the server's own words, for it to get back when asked for
// fixes. Those only come for the problems a request names.
const pushed = new WeakMap<LSPClient, Map<string, ServerDiagnostic[]>>();

export const pushedDiagnostics = (client: LSPClient, uri: string) =>
  pushed.get(client)?.get(uri) ?? [];

// Each side escapes a path differently, like a server's %40 for @.
const openFile = (client: LSPClient, uri: string) => {
  const plain = decodeURIComponent(uri);

  return client.workspace.files.find((file) => decodeURIComponent(file.uri) === plain);
};

type Published = { uri: string; version?: number; diagnostics: ServerDiagnostic[] };

const markPublished = (client: LSPClient, { uri, version, diagnostics }: Published) => {
  const file = openFile(client, uri);

  if (!file || (typeof version === 'number' && version !== file.version)) return;

  const known = pushed.get(client) ?? new Map<string, ServerDiagnostic[]>();

  pushed.set(client, known.set(file.uri, diagnostics));

  const view = file.getView();
  const plugin = view && LSPPlugin.get(view);

  if (!view || !plugin) return;

  const { syncedDoc, unsyncedChanges } = plugin;

  setChannel(
    view,
    'push',
    toDiagnostics(syncedDoc, providerDiagnostics(client, diagnostics)).map((item) => ({
      ...item,
      from: unsyncedChanges.mapPos(item.from),
      to: unsyncedChanges.mapPos(item.to),
    })),
  );
};

/** For a server that reports problems when it finds them, as most do, rather than when asked. */
export const pushDiagnostics = {
  clientCapabilities: { textDocument: { publishDiagnostics: { versionSupport: true } } },
  notificationHandlers: {
    'textDocument/publishDiagnostics': (client: LSPClient, params: unknown) => {
      markPublished(client, params as Published);

      return true;
    },
  },
};
