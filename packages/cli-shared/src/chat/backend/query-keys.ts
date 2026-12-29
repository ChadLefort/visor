import type { QueryKey } from '@tanstack/react-query';

const CHAT = 'chat';

export const DASHBOARD_KEY = [CHAT, 'dashboard'] as const;

export const NEEDS_KEY = [CHAT, 'needs'] as const;

export const CHAT_PLACE_KEY = [CHAT, 'place'] as const;

export const TODO_START_KEY = [CHAT, 'todo-start'] as const;

export const startQuestionKey = (about: string) => [CHAT, 'start-question', about] as const;

export const conversationKey = (chat: string) => [CHAT, 'conversation', chat] as const;

export const earlierKey = (chat: string, ...rest: QueryKey) =>
  [CHAT, 'earlier', chat, ...rest] as const;

export const agentKey = (chat: string, agent: string, status: string) =>
  [CHAT, 'agent', chat, agent, status] as const;

export const commitKey = (chat: string, ...rest: QueryKey): QueryKey => [
  CHAT,
  'commit',
  chat,
  ...rest,
];

export const codeColorsKey = (theme: string, language: string, code: string) =>
  [CHAT, 'code-colors', theme, language, code] as const;

// oxlint-disable-next-line visor/comments -- how a key covers the paths under it
// One part per path segment, so the key of a path also covers every path below it.
export const answerKey = (path: string) => [CHAT, 'answer', ...path.split(/[/?]/)] as const;

export const answersOf = (route: string) => answerKey(route.split('/:', 1)[0] ?? route);

export const gitActionKey = (chat: string) => [CHAT, 'git-action', chat] as const;

export const GIT_READS = ['status', 'diff', 'history', 'file'] as const;

type GitRead = (typeof GIT_READS)[number];

export const gitReadKey = (read: GitRead, chat: string, ...rest: QueryKey): QueryKey => [
  CHAT,
  'git',
  read,
  chat,
  ...rest,
];
