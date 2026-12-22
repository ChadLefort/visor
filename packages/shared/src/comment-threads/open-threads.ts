import type { CommentThread, DirectoryComments } from './threads';

export type ReviewFile = { id: string; file: string; line: number; threads: number; at: string };

type OpenThread = Omit<ReviewFile, 'threads'>;

const latest = (started: string | undefined, thread: CommentThread) =>
  thread.replies.reduce((at, reply) => (reply.at > at ? reply.at : at), started ?? '');

export const reviewFiles = (key: string, { sent, agent }: DirectoryComments): ReviewFile[] => {
  const threads: OpenThread[] = [
    ...sent
      .filter(({ comment, thread }) => comment.sentKey === key && !thread.resolved)
      .map(({ comment, thread }) => ({
        id: comment.id,
        file: comment.path,
        line: comment.line,
        at: latest(comment.sentAt, thread),
      })),
    ...agent
      .filter(({ conversation, thread }) => conversation.key === key && !thread.resolved)
      .map(({ comment, thread }) => ({
        id: comment.id,
        file: comment.path,
        line: comment.line,
        at: latest(comment.at, thread),
      })),
  ];

  const files = new Map<string, ReviewFile>();

  for (const thread of threads) {
    const seen = files.get(thread.file);
    const newest = !seen || thread.at > seen.at ? thread : seen;

    files.set(thread.file, { ...newest, threads: (seen?.threads ?? 0) + 1 });
  }

  return [...files.values()].toSorted((a, b) => b.at.localeCompare(a.at));
};
