import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { MAX_EARLIER_PAGES } from '@visor/shared/chats/conversation';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { IMAGE_REFS_HEADERS } from '@visor/shared/images/attachments';
import type { Message } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { useState } from 'react';

import { conversation, keyed } from '~/web/data/conversations';

const earlierKey = (key: string, anchor: string | undefined, pages: number) =>
  ['earlier', key, anchor, pages] as const;

type Kept = { latest: Message[]; slid: Message[] };

export const keepSlid = (kept: Kept, latest: Message[]): Kept => {
  const shown = new Set(latest.map((item) => item.id));

  return { latest, slid: [...kept.slid, ...kept.latest.filter((item) => !shown.has(item.id))] };
};

export const joinMessages = (lists: Message[][]) => {
  const seen = new Set<string>();

  return lists
    .flat()
    .reverse()
    .filter((item) => !seen.has(item.id) && Boolean(seen.add(item.id)))
    .reverse();
};

/**
 * The snapshot with older messages before its own, a page more each time `show` runs. Older pages
 * are read once per ask, not again as each new message moves the latest page along, so the
 * messages that page lets go of meanwhile are kept here.
 */
export const useEarlierMessages = (snapshot: ConversationSnapshot) => {
  const key = snapshot.ticket.key;
  const [pages, setPages] = useState(0);
  // The first message when earlier ones were first asked for, so each opening reads its own pages.
  const [anchor, setAnchor] = useState<string>();
  const [kept, setKept] = useState<Kept>({ latest: snapshot.messages, slid: [] });

  if (kept.latest !== snapshot.messages) {
    setKept(pages ? keepSlid(kept, snapshot.messages) : { latest: snapshot.messages, slid: [] });
  }

  const earlier = useQuery({
    queryKey: earlierKey(key, anchor, pages),
    queryFn: ({ signal }) =>
      call(
        conversation.earlier.$get(
          { ...keyed(key), query: { pages: String(pages) } },
          { init: { signal, headers: IMAGE_REFS_HEADERS } },
        ),
      ),
    enabled: pages > 0,
    // Read again, the pages would start later and drop the oldest messages shown.
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });

  const show = () => {
    setAnchor((current) => current ?? snapshot.messages[0]?.id ?? '');
    setPages((count) => count + 1);
  };

  if (!pages) return { snapshot, more: Boolean(snapshot.earlier), loading: false, show };

  const more = earlier.data ? Boolean(earlier.data.earlier) : Boolean(snapshot.earlier);

  return {
    snapshot: {
      ...snapshot,
      messages: joinMessages([earlier.data?.messages ?? [], kept.slid, snapshot.messages]),
    },
    more: more && pages < MAX_EARLIER_PAGES,
    // Only an ask shows as pending, not a refetch in the background.
    loading: earlier.isLoading || earlier.isPlaceholderData,
    error: earlier.error,
    show,
  };
};
