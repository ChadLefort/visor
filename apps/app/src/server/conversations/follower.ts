import type { ConversationId, LiveState } from '@earendil-works/pi-durable';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { providerTraits } from '~/server/models/provider-traits';
import { conversationCommits } from '~/server/runtime/commits';
import type { CommitCounts } from '~/server/runtime/commits';
import { withLive } from '~/server/runtime/snapshot/snapshot';
import type { TranscriptPage } from '~/server/runtime/snapshot/transcript-page';

export type SnapshotOptions = { imageRefs?: boolean };

export type SnapshotRead = { value: ConversationSnapshot; page: TranscriptPage };

type Held = { settled: number; commits: number; at: number; read: Promise<SnapshotRead> };

type Followed = { streams: number; held?: Held; page?: TranscriptPage };

// oxlint-disable-next-line visor/comments -- usage and settings change outside Pi Durable commits
// Usage and settings live outside the Harness, so a stream reads them again at least this often.
const FOLLOW_REUSE_MS = 5000;

const followsOn = (value: ConversationSnapshot, live: Readonly<LiveState>) =>
  (live.run ? String(live.run.taskId) : undefined) === value.responseActivity?.id &&
  !providerTraits(value.ticket.provider).turnTool;

/**
 * Follows conversations for their open streams, which share each read of one between them. Its page
 * of messages is kept until the last of them closes, except with pictures inline, whose data would
 * stay in memory.
 */
export const createFollower = (
  read: (key: string, options?: SnapshotOptions, kept?: TranscriptPage) => Promise<SnapshotRead>,
  commits: CommitCounts,
  root: ConversationId,
) => {
  const followed = new Map<string, Followed>();

  return (key: string, id: ConversationId, options?: SnapshotOptions) => {
    const name = `${id}:${options?.imageRefs ? 'refs' : 'inline'}:${key}`;
    const shared = followed.get(name) ?? { streams: 0 };

    followed.set(name, shared);
    shared.streams++;

    const settled = () =>
      (commits.settledConversations.get(id) ?? 0) + (commits.settledConversations.get(root) ?? 0);

    const start = () => {
      const held: Held = {
        settled: settled(),
        commits: conversationCommits(commits, id),
        at: Date.now(),
        read: read(key, options, shared.page),
      };

      shared.held = held;
      held.read.then(
        ({ page }) => {
          if (options?.imageRefs) shared.page = page;
        },
        () => {
          if (shared.held === held) delete shared.held;
        },
      );

      return held;
    };

    return {
      read: async (live: Readonly<LiveState> | undefined): Promise<ConversationSnapshot> => {
        const { held } = shared;

        if (held && held.settled === settled() && Date.now() - held.at < FOLLOW_REUSE_MS) {
          const same = held.commits === conversationCommits(commits, id);
          const { value, page } = await held.read;

          if (live && followsOn(value, live)) return withLive(value, live, page.thinking);

          if (!live && same) return value;
        }

        const next = shared.held && shared.held !== held ? shared.held : start();

        return (await next.read).value;
      },
      release: () => {
        if (--shared.streams === 0) followed.delete(name);
      },
    };
  };
};
