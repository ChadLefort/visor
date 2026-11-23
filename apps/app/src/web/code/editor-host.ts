import type { QueryClient } from '@tanstack/react-query';
import { createEditorNavigation } from '@visor/editor/file-editor/file-opener';
import type { EditorHost } from '@visor/editor/host';
import { preloadable } from '@visor/ui/preloadable';
import { lazy } from 'react';

import { gitTabLabel, hasFiles } from '@/web/git/git-views';

import { askAgent, askTarget, runningIn, startChatWith } from './ask-agent';
import { FolderComments } from './comment-threads';
import { watchFolderChanges } from './folder-changes';
import { OpenInPi } from './OpenInPi';
import { SideChats } from './SideChats';

// Comments and previews bring the Markdown renderer and editor, so their code waits for the Code
// view, whose route loads it with the page (`preloadEditorHost`), rather than coming with the
// workspace.
const CommentEditor = preloadable(() =>
  import('./EditorHostParts').then((module) => module.CommentEditor),
);

const MarkdownPreview = preloadable(() =>
  import('./EditorHostParts').then((module) => module.MarkdownPreview),
);

const CommentCard = preloadable(() =>
  import('@/web/shared/review/Comment').then((module) => module.ReviewCommentCard),
);

const SentCommentCard = preloadable(() =>
  import('./CommentCards').then((module) => module.SentCommentCard),
);

const AgentCommentCard = preloadable(() =>
  import('./CommentCards').then((module) => module.AgentCommentCard),
);

export const preloadEditorHost = async () => {
  await Promise.all([
    CommentEditor.preload(),
    MarkdownPreview.preload(),
    CommentCard.preload(),
    SentCommentCard.preload(),
    AgentCommentCard.preload(),
  ]);
};

/**
 * How the editor asks in a folder. A comment sent now calls `onSent` with the conversation it went
 * to, which the app uses to show it, where the answer comes.
 */
export const sessionAgent = (
  client: QueryClient,
  folder: string,
  onSent?: (key: string) => void,
): ReturnType<EditorHost['agent']> => ({
  target: () => askTarget(client, folder)?.summary,
  ask: async (question, key) => (await askAgent(client, folder, question, key)).summary,
  sendComments: async (key) => {
    const sent = await askAgent(client, folder, '', key);

    onSent?.(sent.key);

    return sent.summary;
  },
  startChat: (question) => startChatWith(client, folder, question),
  diffKey: () => askTarget(client, folder)?.key,
  running: () => runningIn(client, folder),
});

export const editorHost: EditorHost = {
  navigation: createEditorNavigation(),
  agent: (client, folder) => sessionAgent(client, folder),
  CommentEditor,
  CommentCard,
  SentCommentCard,
  AgentCommentCard,
  FolderComments,
  watchFolderChanges,
  TerminalPane: lazy(() =>
    import('@/web/terminal/TerminalPanel').then((module) => ({ default: module.TerminalPane })),
  ),
  DiffModal: lazy(() =>
    import('@/web/git/GitWindow').then((module) => ({ default: module.GitModal })),
  ),
  MarkdownPreview,
  OpenInPi,
  SideChats,
  git: {
    Panel: lazy(() =>
      import('@/web/git/CodeGit').then((module) => ({ default: module.CodeGitPanel })),
    ),
    View: lazy(() =>
      import('@/web/git/CodeGitFiles').then((module) => ({ default: module.CodeGitView })),
    ),
    Files: lazy(() =>
      import('@/web/git/CodeGitFiles').then((module) => ({ default: module.CodeGitFiles })),
    ),
    hasFiles,
    label: gitTabLabel,
  },
};
