import { useInfiniteQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { apiPath } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { ConversationSnapshotSchema } from '@visor/shared/chats/conversation';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { joinEarlier, keepSlid, nextEarlier } from '@visor/shared/transcript/earlier-messages';
import type { KeptMessages } from '@visor/shared/transcript/earlier-messages';
import { useState } from 'react';
import * as z from 'zod/mini';

import { earlierKey } from '../backend/query-keys';

const EarlierSchema = z.pick(ConversationSnapshotSchema, { messages: true, before: true });

export const useEarlierMessages = (snapshot: ConversationSnapshot) => {
  const { chats } = useApp();
  const { messages, ticket } = snapshot;
  const [kept, setKept] = useState<KeptMessages>({ latest: messages, slid: [] });
  const { before } = kept;

  if (kept.latest !== messages) setKept(keepSlid(kept, messages));

  const read = useInfiniteQuery({
    queryKey: earlierKey(ticket.key, before),
    queryFn: ({ signal, pageParam }) =>
      chats.get(
        withQuery(apiPath('earlierMessages', { key: ticket.key }), { before: pageParam }),
        EarlierSchema,
        signal,
      ),
    enabled: before !== undefined,
    initialPageParam: before ?? '',
    getNextPageParam: nextEarlier,
    staleTime: Infinity,
  });

  if (before === undefined) {
    return {
      snapshot,
      earlier: {
        more: Boolean(snapshot.before),
        loading: false,
        error: null,
        show: () => setKept({ ...kept, before: snapshot.before }),
      },
    };
  }

  const loading = read.isLoading || read.isFetchingNextPage;

  return {
    snapshot: { ...snapshot, messages: joinEarlier(read.data?.pages ?? [], kept) },
    earlier: {
      more: read.data ? read.hasNextPage : true,
      loading,
      error: loading ? null : read.error,
      show: () => void (read.data ? read.fetchNextPage() : read.refetch()),
    },
  };
};
