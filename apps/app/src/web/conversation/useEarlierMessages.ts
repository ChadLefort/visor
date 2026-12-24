import { useInfiniteQuery } from '@tanstack/react-query';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { IMAGE_REFS_HEADERS } from '@visor/shared/images/attachments';
import { joinEarlier, keepSlid, nextEarlier } from '@visor/shared/transcript/earlier-messages';
import type { KeptMessages } from '@visor/shared/transcript/earlier-messages';
import { call } from '@visor/ui/api';
import { useState } from 'react';

import { conversation, keyed } from '~/web/data/conversations';

const earlierKey = (key: string, before: string | undefined) => ['earlier', key, before] as const;

/**
 * The snapshot with older messages before its own, a page more each time `show` runs. Older pages
 * are read once per ask, not again as each new message moves the latest page along, so the
 * messages that page lets go of meanwhile are kept here.
 */
export const useEarlierMessages = (snapshot: ConversationSnapshot) => {
  const key = snapshot.ticket.key;
  const [kept, setKept] = useState<KeptMessages>({ latest: snapshot.messages, slid: [] });
  const { before } = kept;

  if (kept.latest !== snapshot.messages) setKept(keepSlid(kept, snapshot.messages));

  const earlier = useInfiniteQuery({
    queryKey: earlierKey(key, before),
    queryFn: ({ signal, pageParam }) =>
      call(
        conversation.earlier.$get(
          { ...keyed(key), query: { before: pageParam } },
          { init: { signal, headers: IMAGE_REFS_HEADERS } },
        ),
      ),
    enabled: before !== undefined,
    initialPageParam: before ?? '',
    getNextPageParam: nextEarlier,
    staleTime: Infinity,
  });

  if (before === undefined) {
    return {
      snapshot,
      more: Boolean(snapshot.before),
      loading: false,
      show: () => setKept({ ...kept, before: snapshot.before }),
    };
  }

  const loading = earlier.isLoading || earlier.isFetchingNextPage;

  return {
    snapshot: { ...snapshot, messages: joinEarlier(earlier.data?.pages ?? [], kept) },
    more: earlier.data ? earlier.hasNextPage : true,
    loading,
    error: loading ? undefined : earlier.error,
    show: () => void (earlier.data ? earlier.fetchNextPage() : earlier.refetch()),
  };
};
