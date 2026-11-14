import type { EditorDialog } from '../file-editor/file-opener';
import { languageServerReady, loadLanguageServer } from '../file-editor/session';
import type { FileSession } from '../file-editor/session';
import { goToLocation } from '../lsp/file-editor-language';
import { lspServerOf } from '../lsp/language';
import { NO_SERVER } from '../lsp/status';

const loadSymbols = () => import('../lsp/symbols');

type Places = Pick<Extract<EditorDialog, { kind: 'places' }>, 'label' | 'placeholder' | 'places'>;

const showPlaces = (session: FileSession, places: Places, otherwise: string) => {
  const shown = session.navigation.showEditorDialog({
    kind: 'places',
    folder: session.folder,
    ...places,
    onOpen: (place) => goToLocation(session, place),
  });

  if (!shown) session.announce(otherwise);
};

export const fileSymbolsHere = async (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  session.announce('Finding symbols…');
  await languageServerReady(session);

  const { fileSymbols } = await loadSymbols();
  const found = await fileSymbols(view, session.path);

  session.publish({ message: undefined });

  if (found === undefined) return;

  if (typeof found === 'string') session.announce(found);
  else if (!found.length) session.announce('No symbols in this file');
  else
    showPlaces(
      session,
      { label: 'Symbols in this file', placeholder: 'Filter symbols', places: found },
      `${found.length} symbols`,
    );
};

export const projectSymbolsHere = async (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  await languageServerReady(session);

  const { hasLanguageServer, projectSymbols } = await loadSymbols();

  if (!hasLanguageServer(view)) {
    session.announce(NO_SERVER);

    return;
  }

  const shown = session.navigation.showEditorDialog({
    kind: 'project-symbols',
    folder: session.folder,
    search: (query) => projectSymbols(view, session.folder, query),
    onOpen: (place) => goToLocation(session, place),
  });

  if (!shown) session.announce('Can’t show project symbols here');
};

/** This file's errors and warnings, from what the editor's already marked, so asking costs nothing. */
export const problemsHere = async (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  await languageServerReady(session);

  const [{ problemRows }, { hasLanguageServer }] = await Promise.all([
    loadLanguageServer(),
    loadSymbols(),
  ]);

  // Without a server nothing's looked, which isn't the same as there being nothing wrong.
  if (!hasLanguageServer(view)) {
    session.announce(NO_SERVER);

    return;
  }

  const places = problemRows(view, session.path);

  if (!places.length) session.announce('No problems in this file');
  else
    showPlaces(
      session,
      { label: 'Problems in this file', placeholder: 'Filter problems', places },
      `${places.length} problems`,
    );
};

/** What calls the function under the cursor and what it calls, in a picker that goes between them. */
export const callHierarchyHere = async (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  session.announce('Finding calls…');
  await languageServerReady(session);

  const { callItemHere, findCalls } = await import('../lsp/calls');
  const item = await callItemHere(view, session.folder);

  session.publish({ message: undefined });

  if (item === undefined) return;

  if (typeof item === 'string') {
    session.announce(item);

    return;
  }

  const shown = session.navigation.showEditorDialog({
    kind: 'calls',
    folder: session.folder,
    name: item.name,
    asked: `${item.uri}:${item.selectionRange.start.line}:${item.selectionRange.start.character}`,
    find: (direction) => findCalls(view, session.folder, item, direction),
    onOpen: (place) => goToLocation(session, place),
  });

  if (!shown) session.announce('Can’t show calls here');
};

/** For when it gets confused: what it had is dropped, and the file connects to a new one. */
export const restartServerHere = async (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  session.announce('Restarting the language server…');

  const [{ stopLspServer }, { forgetKnownSymbols }, { hasLanguageServer }] = await Promise.all([
    import('../lsp/sessions'),
    import('../lsp/outline'),
    loadSymbols(),
  ]);

  const server = lspServerOf(session.path);

  if (server) stopLspServer(session.folder, server);

  forgetKnownSymbols();
  await languageServerReady(session);

  // A start already under way finishes with no server when this stops it, so it takes another.
  if (!hasLanguageServer(view)) await languageServerReady(session);

  if (!view.dom.isConnected) return;

  session.announce(
    hasLanguageServer(view) ? 'Language server restarted' : 'No language server for this file',
  );
};

/** Whether this file's server is up, and if it isn't, why, which asks for it first. */
export const serverStatusHere = async (session: FileSession) => {
  const { view } = session;

  if (!view) return;

  await languageServerReady(session);

  const { hasLanguageServer } = await loadSymbols();

  session.announce(hasLanguageServer(view) ? 'The language server is running' : NO_SERVER);
};

export const toggleInlayHintsHere = async (session: FileSession) => {
  const { toggleInlayHints } = await import('../lsp/inlay-hints');

  session.announce(toggleInlayHints() ? 'Inlay hints on' : 'Inlay hints off');
};
