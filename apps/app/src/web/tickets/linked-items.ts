import type { Ticket } from '@visor/shared/chats/ticket';
import type { LinkedNow } from '@visor/shared/link/link';
import { priorityItems, remoteItems } from '@visor/shared/needs-you/priority';
import type { RemoteItem } from '@visor/shared/needs-you/priority';

import { useLinkedNow } from '~/web/instances/useInstances';
import { projectSplits } from '~/web/orchestration/fold';

const remoteSplits = (now: LinkedNow) =>
  now.flatMap(({ instance, splits = [] }) =>
    splits.map((item): RemoteItem => ({ ...item, instance })),
  );

// One empty answer however the read stands, so the sidebar's lists aren't worked out again when it
// lands with no instance linked.
const NOTHING_LINKED: LinkedNow = [];

const useAnsweredNow = () => {
  const { data, isError } = useLinkedNow();

  return isError || !data?.length ? NOTHING_LINKED : data;
};

// The read comes first in each hook below: the React Compiler leaves `f(g(useHook()))` unmemoized,
// so every render would hand out new lists.

export const useLinkedItems = () => {
  const now = useAnsweredNow();

  return priorityItems({ tickets: remoteItems(now) });
};

export const useLinkedSplits = (chats: readonly Ticket[]) => {
  const now = useAnsweredNow();

  return projectSplits(remoteSplits(now), chats);
};
