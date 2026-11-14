import type { AgentCard, CommentThread, SentCard } from '@visor/editor/host';

/** A file with review threads still open in this conversation, and the line to go back to. */
export type ReviewFile = { file: string; line: number; threads: number; at: string };

type OpenThread = { file: string; line: number; at: string };

const latest = (started: string | undefined, thread: CommentThread) =>
  thread.replies.reduce((at, reply) => (reply.at > at ? reply.at : at), started ?? '');

/**
 * The files whose review threads, either side's, are still open in this conversation, one each,
 * newest activity first. Each goes back to the line of its newest thread.
 */
export const reviewFiles = (
  key: string,
  { sent, agent }: { sent: SentCard[]; agent: AgentCard[] },
): ReviewFile[] => {
  const threads: OpenThread[] = [
    ...sent
      .filter(({ comment, thread }) => comment.sentKey === key && !thread.resolved)
      .map(({ comment, thread }) => ({
        file: comment.path,
        line: comment.line,
        at: latest(comment.sentAt, thread),
      })),
    ...agent
      .filter(({ conversation, thread }) => conversation.key === key && !thread.resolved)
      .map(({ comment, thread }) => ({
        file: comment.path,
        line: comment.line,
        at: latest(comment.at, thread),
      })),
  ];

  const files = new Map<string, ReviewFile>();

  for (const thread of threads) {
    const seen = files.get(thread.file);
    const newer = !seen || thread.at > seen.at;

    files.set(thread.file, {
      file: thread.file,
      line: newer ? thread.line : seen.line,
      threads: (seen?.threads ?? 0) + 1,
      at: newer ? thread.at : seen.at,
    });
  }

  return [...files.values()].toSorted((a, b) => b.at.localeCompare(a.at));
};
