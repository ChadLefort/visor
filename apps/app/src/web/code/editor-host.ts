import type { QueryClient } from '@tanstack/react-query';
import { createEditorNavigation } from '@visor/editor/file-editor/file-opener';
import type { EditorHost } from '@visor/editor/host';
import { preloadable } from '@visor/ui/preloadable';
import { lazy } from 'react';

import { gitTabLabel, hasFiles } from '~/web/git/git-views';

import {
  askAgent,
  askTarget,
  conversationsFrom,
  runningIn,
  sendComment,
  startChatWith,
} from './ask-agent';
import { DirectoryComments } from './comment-threads';
import { watchDirectoryChanges } from './directory-changes';
import { OpenInPi } from './OpenInPi';
import { SideChats } from './SideChats';

const CommentEditor = preloadable(() =>
  import('./EditorHostParts').then((module) => module.CommentEditor),
);

const MarkdownPreview = preloadable(() =>
  import('./EditorHostParts').then((module) => module.MarkdownPreview),
);

const CommentCard = preloadable(() =>
  import('~/web/shared/review/Comment').then((module) => module.ReviewCommentCard),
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

export const sessionAgent = (
  client: QueryClient,
  directory: string,
  onSent?: (key: string) => void,
): ReturnType<EditorHost['agent']> => ({
  target: () => askTarget(client, directory)?.summary,
  ask: async (question, key) => (await askAgent(client, directory, question, key)).summary,
  sendComment: async (comment, key) => {
    const to = conversationsFrom(client, directory).find((item) => item.key === key);

    if (key && !to) throw new Error('That conversation is gone. Pick another one');

    return sendComment(client, directory, comment, to);
  },
  sendComments: async (key) => {
    const sent = await askAgent(client, directory, '', key);

    onSent?.(sent.key);

    return sent.summary;
  },
  startChat: (question) => startChatWith(client, directory, question),
  diffKey: () => askTarget(client, directory)?.key,
  running: () => runningIn(client, directory),
});

export const editorHost: EditorHost = {
  navigation: createEditorNavigation(),
  agent: (client, directory) => sessionAgent(client, directory),
  CommentEditor,
  CommentCard,
  SentCommentCard,
  AgentCommentCard,
  DirectoryComments,
  watchDirectoryChanges,
  TerminalPane: lazy(() =>
    import('~/web/terminal/TerminalPanel').then((module) => ({ default: module.TerminalPane })),
  ),
  DiffModal: lazy(() =>
    import('~/web/git/GitWindow').then((module) => ({ default: module.GitModal })),
  ),
  MarkdownPreview,
  OpenInPi,
  SideChats,
  git: {
    Panel: lazy(() =>
      import('~/web/git/CodeGit').then((module) => ({ default: module.CodeGitPanel })),
    ),
    View: lazy(() =>
      import('~/web/git/CodeGitFiles').then((module) => ({ default: module.CodeGitView })),
    ),
    Files: lazy(() =>
      import('~/web/git/CodeGitFiles').then((module) => ({ default: module.CodeGitFiles })),
    ),
    hasFiles,
    label: gitTabLabel,
  },
};
