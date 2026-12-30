import { restoreAfterTest } from '@visor/testing/render.fixture';

import type { NativeComments } from '../host';
import { attachSession, createFileSession } from './session';

export const openEditor = (
  directory: string,
  path: string,
  text = 'const x = 1;\n',
  native?: NativeComments,
) => {
  const parent = document.createElement('div');

  document.body.append(parent);

  const session = createFileSession({
    folder: directory,
    file: { path, text, revision: 'rev-1', size: text.length },
    theme: 'github-dark',
    vim: false,
    readOnly: false,
    agent: {
      target: () => undefined,
      ask: async () => '',
      sendComment: async () => '',
      sendComments: async () => '',
      startChat: async () => '',
      diffKey: () => undefined,
      running: () => undefined,
    },
    navigation: {
      connect: () => () => {},
      connectDialogs: () => () => {},
      openFile: () => true,
      stepHistory: () => false,
      listedFiles: () => [],
      arrivalColumn: () => 1,
      showEditorDialog: () => false,
    },
    files: {
      read: async () => ({ path, text: '', revision: 'rev-1', size: 0 }),
      isDirty: () => false,
      write: async () => [],
      saved: () => {},
    },
    refreshTree: async () => {},
    ...(native ? { native } : {}),
  });

  const detach = attachSession(session, parent, { onSaved: () => {} });

  restoreAfterTest(() => {
    detach();
    parent.remove();
  });

  return session;
};
