import { useDebouncer } from '@tanstack/react-pacer/debouncer';
import { noop, queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { ConversationSnapshotSchema } from '@visor/shared/chats/conversation';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { ticketPath } from '@visor/shared/chats/ticket-path';
import { IMAGE_REFS_HEADERS } from '@visor/shared/images/attachments';
import { VIEW_STREAMS } from '@visor/shared/streams/transport';
import { ApiError, call } from '@visor/ui/api';

import { conversation, keyed } from '~/web/data/conversations';
import { fallbackPolling, useEventStream } from '~/web/data/event-stream';
import { controlledTabsKey, snapshotKey } from '~/web/data/query-keys';

export const snapshotOptions = (key: string) =>
  queryOptions({
    queryKey: snapshotKey(key),
    queryFn: ({ signal }) =>
      call(conversation.$get(keyed(key), { init: { signal, headers: IMAGE_REFS_HEADERS } })),
    enabled: Boolean(key),
    ...fallbackPolling,
  });

export const useSnapshot = (key: string) => useQuery(snapshotOptions(key));

export const useLiveSnapshot = (key: string, paused = false) => {
  const snapshot = useSnapshot(key);

  // Its connection only feeds the page's one connection notice.
  useEventStream(
    paused ? null : `${ticketPath(key)}/events`,
    VIEW_STREAMS.snapshot.event,
    snapshotKey(key),
    ConversationSnapshotSchema,
    'messages',
    [{ event: VIEW_STREAMS.snapshot.notice, key: controlledTabsKey(key) }],
  );

  return snapshot;
};

export const isStale = (error: unknown) => error instanceof ApiError && error.code === 'stale';

export const showInSnapshot = (
  client: QueryClient,
  key: string,
  part: Partial<ConversationSnapshot>,
) =>
  client.setQueryData<ConversationSnapshot>(
    snapshotKey(key),
    (snapshot) => snapshot && { ...snapshot, ...part },
  );

export const usePrefetchSnapshot = (key: string) => {
  const client = useQueryClient();
  const start = () => void client.query(snapshotOptions(key)).catch(noop);
  const rest = useDebouncer(start, { wait: 100 });

  return {
    onHoverStart: rest.maybeExecute,
    onHoverEnd: rest.cancel,
    onPressStart: start,
  };
};
