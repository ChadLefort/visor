import { useLayoutEffect } from 'react';

import { languageServerReady } from '../file-editor/session';
import type { FileSession } from '../file-editor/session';
import { goToLocation } from '../lsp/file-editor-language';
import { lspLanguage } from '../lsp/language';
import {
  followOutlineFile,
  leaveOutlineFile,
  type OutlineFile,
  readOutline,
  setOutline,
} from './outline-feed';

// A server that couldn't start leaves nothing connected, however long it was waited for.
const startServer = async (session: FileSession) => {
  await languageServerReady(session);

  if (session.view && !readOutline().connected) setOutline({ status: 'no-server' });
};

const outlineFile = (session: FileSession): OutlineFile => ({
  path: session.path,
  hasServer: Boolean(lspLanguage(session.path)),
  isView: (view) => view === session.view,
  go: ({ line, column }) => {
    goToLocation(session, { path: session.path, line, column });
    session.view?.focus();
  },
  focus: () => session.view?.focus(),
  startServer: () => startServer(session),
});

/**
 * Tells the Code view's panes which file this is, in the same commit as attaching the session, and
 * again when this editor takes focus, if another one's showing.
 */
export const useOutlineFeed = (session: FileSession) => {
  useLayoutEffect(() => {
    const file = outlineFile(session);
    const dom = session.view?.dom;
    const onFocus = () => followOutlineFile(file);

    followOutlineFile(file);
    dom?.addEventListener('focusin', onFocus);

    return () => {
      dom?.removeEventListener('focusin', onFocus);
      leaveOutlineFile(file);
    };
  }, [session]);
};
