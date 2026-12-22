import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { ReviewFile } from '@visor/shared/comment-threads/open-threads';

import { NOTHING_ATTACHED } from '../attached/attached';
import type { Attached } from '../attached/attached';

type ClientHolds = { attached?: Attached; review: readonly ReviewFile[] };

export const dockHolds = (
  { agents = [], split, council, pending }: ConversationSnapshot,
  { attached: { quote, comments } = NOTHING_ATTACHED, review }: ClientHolds,
) => {
  const run = council?.runs.at(-1);

  return {
    split: Boolean(split?.proposal?.lines.length),
    runs: Boolean(split?.runs.length),
    councilCard: council?.proposal !== undefined,
    landing: run?.phase === 'decide',
    council: run !== undefined,
    agents: agents.some((agent) => !agent.council),
    queue: pending.length > 0,
    review: review.length > 0,
    attached: Boolean(quote) || comments.length > 0,
  };
};

export type DockKind = keyof ReturnType<typeof dockHolds>;
