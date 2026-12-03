import { UiPreferencesContext } from '@visor/ui/preferences/context';
import type { ReactNode } from 'react';
import { useState } from 'react';

import type { EditorHost } from '../host';
import { createEditorNavigation } from './file-opener';

const unexpected = async (): Promise<never> => {
  throw new Error('This editor test does not send to an agent.');
};

const empty = () => null;

export const createTestEditorHost = (overrides: Partial<EditorHost> = {}): EditorHost => ({
  navigation: createEditorNavigation(),
  agent: () => ({
    target: () => 'Fix the thing',
    diffKey: () => 'DEMO-1',
    running: () => undefined,
    ask: unexpected,
    sendComments: unexpected,
    startChat: unexpected,
  }),
  CommentEditor: empty,
  CommentCard: empty,
  SentCommentCard: empty,
  AgentCommentCard: empty,
  DirectoryComments: ({ children }) => children({ sent: [], agent: [] }),
  watchDirectoryChanges: () => () => {},
  TerminalPane: empty,
  DiffModal: empty,
  MarkdownPreview: empty,
  OpenInPi: empty,
  SideChats: empty,
  ...overrides,
});

export const FixturePreferences = ({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) => {
  const [vim, setVim] = useState(enabled);

  Object.assign(window, { vimOff: () => setVim(false) });

  return (
    <UiPreferencesContext value={{ vim, pets: false, setVim }}>{children}</UiPreferencesContext>
  );
};
