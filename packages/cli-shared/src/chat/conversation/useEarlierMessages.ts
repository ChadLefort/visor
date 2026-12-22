import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { apiPath } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { ConversationSnapshotSchema, MAX_EARLIER_PAGES } from '@visor/shared/chats/conversation';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { joinMessages, keepSlid } from '@visor/shared/transcript/earlier-messages';
import type { KeptMessages } from '@visor/shared/transcript/earlier-messages';
import { useState } from 'react';
import * as z from 'zod/mini';

import { earlierKey } from '../backend/query-keys';

const EarlierSchema = z.pick(ConversationSnapshotSchema, { messages: true, earlier: true });

type Asked = { pages: number; from?: string };

export const useEarlierMessages = (snapshot: ConversationSnapshot) => {
  const { chats } = useApp();
  const { messages, ticket } = snapshot;
  const [{ pages, from }, setAsked] = useState<Asked>({ pages: 0 });
  const [kept, setKept] = useState<KeptMessages>({ latest: messages, slid: [] });

  if (kept.latest !== messages) {
    setKept(pages ? keepSlid(kept, messages) : { latest: messages, slid: [] });
  }

  const { data, error, isLoading, isPlaceholderData } = useQuery({
    queryKey: earlierKey(ticket.key, from, pages),
    queryFn: ({ signal }) =>
      chats.get(
        withQuery(apiPath('earlierMessages', { key: ticket.key }), { pages: String(pages) }),
        EarlierSchema,
        signal,
      ),
    enabled: pages > 0,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });

  return {
    snapshot: pages
      ? { ...snapshot, messages: joinMessages([data?.messages ?? [], kept.slid, messages]) }
      : snapshot,
    earlier: {
      more: Boolean((data ?? snapshot).earlier) && pages < MAX_EARLIER_PAGES,
      loading: isLoading || isPlaceholderData,
      error,
      show: () =>
        setAsked((asked) => ({ pages: asked.pages + 1, from: asked.from ?? messages[0]?.id })),
    },
  };
};
