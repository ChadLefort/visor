export const GIT_READS = ['git', 'diff', 'history', 'new-file'] as const;

export const GIT_FRESH_MS = 5000;

type GitRead = (typeof GIT_READS)[number];

export const gitReadKey = (read: GitRead, chat: string, ...rest: readonly unknown[]) => [
  'chat',
  read,
  chat,
  ...rest,
];
