import { useDebouncer } from '@tanstack/react-pacer/debouncer';
import { noop, queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { apiPath } from '@visor/shared/api/api-paths';
import { ConversationSnapshotSchema } from '@visor/shared/chats/conversation';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { worksInVm } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { IMAGE_REFS_HEADERS } from '@visor/shared/images/attachments';
import { VIEW_STREAMS } from '@visor/shared/streams/transport';
import { ApiError, call } from '@visor/ui/api';

import { conversation, keyed } from '~/web/data/conversations';
import { useDashboardPart } from '~/web/data/dashboard';
import { fallbackPolling, useEventStream } from '~/web/data/event-stream';
import { controlledTabsKey, snapshotKey } from '~/web/data/query-keys';
import { usePaneCovered } from '~/web/panes/window/usePaneCovered';

const isGone = (error: unknown) => error instanceof ApiError && error.code === 'not-found';

export const snapshotOptions = (key: string) =>
  queryOptions({
    queryKey: snapshotKey(key),
    queryFn: ({ signal }) =>
      call(conversation.$get(keyed(key), { init: { signal, headers: IMAGE_REFS_HEADERS } })),
    enabled: Boolean(key),
    ...fallbackPolling,
    refetchInterval: (query) =>
      isGone(query.state.error) ? false : fallbackPolling.refetchInterval(query),
  });

export const useSnapshot = (key: string) => useQuery(snapshotOptions(key));

export const useLiveSnapshot = (key: string, paused = false) => {
  const covered = usePaneCovered();

  const listed = useDashboardPart((dashboard) => {
    const ticket = conversationsOf(dashboard).find((item) => item.key === key);

    return { inVm: !ticket || worksInVm(ticket), starting: Boolean(ticket?.starting) };
  }).data;

  const snapshot = useQuery({
    ...snapshotOptions(key),
    enabled: Boolean(key) && !listed?.starting,
    ...(covered && { refetchInterval: false, refetchOnWindowFocus: false }),
  });

  const inVm = snapshot.data ? worksInVm(snapshot.data.ticket) : listed?.inVm === true;

  // oxlint-disable-next-line visor/comments -- A VM can be stopped or deleted while Visor itself runs
  // So its chat is streamed only once it can be read, and never counts as Visor's connection.
  useEventStream(
    paused || covered || listed?.starting || (inVm && !snapshot.isSuccess)
      ? null
      : apiPath('chatEvents', { key }),
    VIEW_STREAMS.snapshot.event,
    snapshotKey(key),
    ConversationSnapshotSchema,
    'messages',
    [{ event: VIEW_STREAMS.snapshot.notice, key: controlledTabsKey(key) }],
    undefined,
    !inVm,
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
