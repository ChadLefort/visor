import { restoreAfterTest } from '@visor/testing/render.fixture';

import type { NativeComments } from '../host';
import { createEditorNavigation } from './file-opener';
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
    navigation: createEditorNavigation(),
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
    const { view } = session;

    detach();
    // oxlint-disable-next-line visor/comments -- closing keeps the view for reopening, and its timers would outlive the test's page
    view?.destroy();
    parent.remove();
  });

  return session;
};
