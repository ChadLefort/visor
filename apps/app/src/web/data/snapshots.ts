import { useDebouncer } from '@tanstack/react-pacer/debouncer';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { ConversationSnapshotSchema } from '@visor/shared/conversation';
import { VIEW_STREAMS } from '@visor/shared/transport';
import { call, ticketPath } from '@visor/ui/api';

import { conversation, keyed } from '~/web/data/conversations';
import { fallbackPolling, useEventStream } from '~/web/data/event-stream';
import { controlledTabsKey, snapshotKey } from '~/web/data/query-keys';

export const snapshotOptions = (key: string) =>
  queryOptions({
    queryKey: snapshotKey(key),
    queryFn: ({ signal }) => call(conversation.$get(keyed(key), { init: { signal } })),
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

/**
 * A sidebar row's handlers that start its chat or ticket's read before the click: once the pointer
 * rests on it, so sweeping past the list reads nothing, or at once when it's pressed.
 */
export const usePrefetchSnapshot = (key: string) => {
  const client = useQueryClient();
  const start = () => void client.prefetchQuery(snapshotOptions(key));
  const rest = useDebouncer(start, { wait: 100 });

  return {
    onHoverStart: rest.maybeExecute,
    onHoverEnd: rest.cancel,
    onPressStart: start,
  };
};
