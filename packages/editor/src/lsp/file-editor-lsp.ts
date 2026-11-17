import { type Diagnostic, forEachDiagnostic, setDiagnostics } from '@codemirror/lint';
import { LSPPlugin } from '@codemirror/lsp-client';
import { type Compartment, StateEffect, StateField, type Text } from '@codemirror/state';
import {
  EditorView,
  hoverTooltip,
  showTooltip,
  type Tooltip,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { Debouncer } from '@tanstack/pacer/debouncer';

import type { PlaceRow } from '../file-editor/file-opener';
import { NO_SERVER } from '../tab-commands';
import { whileVisible } from '../while-visible';
import { lspCompletion } from './completion';
import {
  providerDiagnostics,
  type ServerDiagnostic,
  setChannel,
  toDiagnostics,
} from './diagnostics';
import { renderDocs } from './docs';
import { lspHighlights } from './highlights';
import { lspInlayHints } from './inlay-hints';
import { lspLint } from './lint';
import { renameBox } from './rename-box';
import { requestResult, SessionClient } from './session-client';
import { askSignature, closeSignature, lspSignature } from './signature';

const PULL_DELAY_MS = 300;

class PullDiagnostics {
  pullLater = new Debouncer(() => void this.pull(), { wait: PULL_DELAY_MS });
  stopRefresh: () => void;
  stopComingBack: () => void;
  destroyed = false;

  constructor(
    readonly view: EditorView,
    readonly client: SessionClient,
  ) {
    this.stopComingBack = whileVisible(() => this.pullLater.maybeExecute());

    this.stopRefresh = client.watchDiagnostics(() => this.pullLater.maybeExecute());
  }

  update(update: ViewUpdate) {
    if (!update.docChanged) return;

    this.client.sync();
    this.client.refreshDiagnostics();
  }

  async pull() {
    const plugin = LSPPlugin.get(this.view);

    if (!plugin) return;

    if (this.destroyed) return;

    const { doc } = this.view.state;

    plugin.client.sync();

    const result = await requestResult<unknown, { items?: ServerDiagnostic[] }>(
      plugin.client,
      'textDocument/diagnostic',
      {
        textDocument: { uri: plugin.uri },
      },
    );

    if (this.destroyed || this.view.state.doc !== doc || !result.ok || !result.value?.items) return;

    setChannel(
      this.view,
      'pull',
      toDiagnostics(doc, providerDiagnostics(plugin.client, result.value.items)),
    );
  }

  destroy() {
    this.destroyed = true;
    this.pullLater.cancel();
    this.stopRefresh();
    this.stopComingBack();
  }
}

type Hover = { contents?: Parameters<LSPPlugin['docToHTML']>[0]; range?: Range } | null;

const askHover = async (plugin: LSPPlugin, pos: number) => {
  plugin.client.sync();

  return requestResult<unknown, Hover>(plugin.client, 'textDocument/hover', {
    textDocument: { uri: plugin.uri },
    position: plugin.toPosition(pos),
  });
};

const mouseHover = hoverTooltip(async (view, pos) => {
  const plugin = LSPPlugin.get(view);

  if (!plugin) return null;

  const result = await askHover(plugin, pos);

  if (!result.ok) return null;

  const hover = result.value;

  if (!hover?.contents) return null;

  const dom = await renderDocs(view, plugin.docToHTML(hover.contents, 'markdown'));

  return {
    pos: hover.range ? plugin.fromPosition(hover.range.start) : pos,
    end: hover.range ? plugin.fromPosition(hover.range.end) : pos,
    above: true,
    create: () => ({ dom }),
  };
});

const setKeyHover = StateEffect.define<Tooltip | null>();

const keyHover = StateField.define<Tooltip | null>({
  create: () => null,
  update: (hover, transaction) => {
    const set = transaction.effects.find((effect) => effect.is(setKeyHover));

    if (set?.is(setKeyHover)) return set.value;

    return transaction.docChanged || transaction.selection ? null : hover;
  },
  provide: (field) => showTooltip.from(field),
});

const clearTips = (view: EditorView) => {
  if (view.state.field(keyHover, false)) view.dispatch({ effects: setKeyHover.of(null) });

  return closeSignature(view);
};

export const lspExtension = (
  client: SessionClient,
  uri: string,
  language: string,
  file?: { folder: string; path: string },
) => [
  client.plugin(uri, language),
  ViewPlugin.define((view) => new PullDiagnostics(view, client)),
  file && client.provider === 'typescript' ? lspLint(file.folder, file.path) : [],
  keyHover,
  mouseHover,
  lspCompletion,
  lspSignature,
  lspHighlights,
  lspInlayHints,
  renameBox,

  EditorView.domEventHandlers({
    blur: (_event, view) => clearTips(view),
    keydown: (event, view) => event.key === 'Escape' && clearTips(view),
  }),
];

/** Takes a stopped server's marks and keys off the file, which would go stale or wait forever. */
export const removeLanguageFeatures = (view: EditorView, features: Compartment) =>
  view.dispatch(setDiagnostics(view.state, []), { effects: features.reconfigure([]) });

/** Tells a server that wants to know a file was saved, since Rust's only runs `cargo check` then. */
export const tellServerSaved = (view: EditorView) => {
  const plugin = LSPPlugin.get(view);
  const sync = plugin?.client.serverCapabilities?.textDocumentSync;

  if (!plugin || !sync || typeof sync === 'number' || !sync.save) return;

  plugin.client.sync();
  plugin.client.notification('textDocument/didSave', { textDocument: { uri: plugin.uri } });
};

export const stillAt = (view: EditorView, doc: Text, pos: number) =>
  view.dom.isConnected && view.state.doc === doc && view.state.selection.main.head === pos;

export const showHover = async (view: EditorView) => {
  const plugin = LSPPlugin.get(view);

  if (!plugin) return NO_SERVER;

  const { doc } = view.state;
  const pos = view.state.selection.main.head;

  const result = await askHover(plugin, pos);

  if (!result.ok) return result.error.message;

  const hover = result.value;

  if (!stillAt(view, doc, pos)) return undefined;

  if (!hover?.contents) return 'Nothing to show about this';

  const dom = await renderDocs(view, plugin.docToHTML(hover.contents, 'markdown'));

  if (stillAt(view, doc, pos))
    view.dispatch({ effects: setKeyHover.of({ pos, create: () => ({ dom }) }) });

  return undefined;
};

type Place = { line: number; character: number };

type Range = { start: Place; end: Place };

type Location = {
  uri?: string;
  targetUri?: string;
  range?: Range;
  targetSelectionRange?: Range;
};

/** A place in the project, counting lines and columns from one. */
export type CodeLocation = { path: string; line: number; column: number; endColumn: number };

export type LocationKind = 'definition' | 'typeDefinition' | 'implementation';

const NOT_FOUND: Record<LocationKind, string> = {
  definition: 'No definition found here',
  typeDefinition: 'No type definition found here',
  implementation: 'No implementation found here',
};

export const relativePath = (folder: string, uri: string) => {
  // Each side escapes differently, like a server's %40 for @, so they're compared as plain text.
  const root = `file://${folder}/`;
  const plain = decodeURIComponent(uri);

  return plain.startsWith(root) ? plain.slice(root.length) : undefined;
};

export const describeLocation = (uri: string) => {
  const plain = decodeURIComponent(uri).replace(/^file:\/\//, '');
  const standard = /\/@typescript\/[^/]+\/lib\/([^/]+)$/.exec(plain)?.[1];

  if (standard) return `TypeScript's ${standard}`;

  return plain.replace(/^.*\/node_modules\//, 'node_modules/');
};

export const findLocation = async (view: EditorView, folder: string, kind: LocationKind) => {
  const plugin = LSPPlugin.get(view);

  if (!plugin) return NO_SERVER;

  const { doc } = view.state;
  const pos = view.state.selection.main.head;

  plugin.client.sync();

  const result = await requestResult<unknown, Location | Location[] | null>(
    plugin.client,
    `textDocument/${kind}`,
    {
      textDocument: { uri: plugin.uri },
      position: plugin.toPosition(pos),
    },
  );

  if (!result.ok) return result.error.message;

  const found = result.value;

  if (!stillAt(view, doc, pos)) return undefined;

  const location = Array.isArray(found) ? found[0] : found;
  const uri = location?.targetUri ?? location?.uri;
  const range = location?.targetSelectionRange ?? location?.range;

  if (!uri || !range) return NOT_FOUND[kind];

  const target = relativePath(folder, uri);

  return target
    ? {
        path: target,
        line: range.start.line + 1,
        column: range.start.character + 1,
        endColumn: range.end.character + 1,
      }
    : `Defined in ${describeLocation(uri)}`;
};

export const findReferences = async (view: EditorView, folder: string, path: string) => {
  const plugin = LSPPlugin.get(view);

  if (!plugin) return NO_SERVER;

  const { doc } = view.state;
  const pos = view.state.selection.main.head;
  const here = plugin.toPosition(pos);

  plugin.client.sync();

  const result = await requestResult<unknown, { uri: string; range: Range }[] | null>(
    plugin.client,
    'textDocument/references',
    {
      textDocument: { uri: plugin.uri },
      position: here,
      context: { includeDeclaration: true },
    },
  );

  if (!result.ok) return result.error.message;

  const found = result.value;

  if (!stillAt(view, doc, pos)) return undefined;

  return (found ?? []).flatMap<CodeLocation>(({ uri, range: { start, end } }) => {
    const target = relativePath(folder, uri);

    const onCursor =
      target === path &&
      start.line === here.line &&
      start.character <= here.character &&
      here.character <= end.character;

    return target && !onCursor
      ? [
          {
            path: target,
            line: start.line + 1,
            column: start.character + 1,
            endColumn: end.character + 1,
          },
        ]
      : [];
  });
};

export const showSignature = async (view: EditorView) => {
  if (!LSPPlugin.get(view)) return NO_SERVER;

  const result = await askSignature(view);

  return typeof result === 'string' ? result : result ? undefined : 'Not inside a call';
};

const isProblem = (severity: Diagnostic['severity']) =>
  severity === 'error' || severity === 'warning';

const collectErrors = (view: EditorView) => {
  const errors: { from: number; message: string; severity: Diagnostic['severity'] }[] = [];

  forEachDiagnostic(view.state, ({ message, severity }, from) => {
    if (isProblem(severity)) errors.push({ from, message, severity });
  });

  return errors.sort((a, b) => a.from - b.from);
};

export const problemRows = (view: EditorView, path: string) =>
  collectErrors(view).map<PlaceRow>(({ from, message, severity }, index) => {
    const { number, from: start } = view.state.doc.lineAt(from);

    return {
      id: `${index}`,
      path,
      line: number,
      column: from - start + 1,
      lineOnly: true,
      tone: severity === 'error' ? 'danger' : 'warning',
      text: `${severity} ${message}`,
      ranges: [[0, severity.length]],
    };
  });

export const errorToward = <T extends { from: number }>(
  errors: readonly T[],
  head: number,
  direction: 'next' | 'previous',
) =>
  direction === 'next'
    ? (errors.find(({ from }) => from > head) ?? errors[0])
    : (errors.findLast(({ from }) => from < head) ?? errors.at(-1));

// CodeMirror's own jump selects the error, which Vim takes as Visual mode, so this only moves.
export const jumpToError = (view: EditorView, direction: 'next' | 'previous') => {
  const error = errorToward(collectErrors(view), view.state.selection.main.head, direction);

  if (!error) return false;

  view.dispatch({
    selection: { anchor: error.from },
    effects: [
      EditorView.scrollIntoView(error.from, { y: 'nearest' }),
      setKeyHover.of({
        pos: error.from,
        create: () => {
          const dom = document.createElement('div');

          dom.className = 'cm-lsp-documentation';
          dom.textContent = error.message;

          return { dom };
        },
      }),
    ],
  });

  return true;
};

export const errorAtCursor = (view: EditorView) => {
  const { head } = view.state.selection.main;
  const line = view.state.doc.lineAt(head);
  let onLine: Pick<Diagnostic, 'from' | 'to' | 'message'> | undefined;
  let atCursor: typeof onLine;

  forEachDiagnostic(view.state, ({ message, severity }, from, to) => {
    if (!isProblem(severity)) return;

    if (from <= head && head <= to) atCursor ??= { from, to, message };

    if (from <= line.to && to >= line.from) onLine ??= { from, to, message };
  });

  return atCursor ?? onLine;
};
