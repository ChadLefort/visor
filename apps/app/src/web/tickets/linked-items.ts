import type { LinkedNow } from '@visor/shared/link';
import { priorityItems, type RemoteItem, remoteItems } from '@visor/shared/priority';
import type { Ticket } from '@visor/shared/types';

import { useLinkedNow } from '~/web/instances/useInstances';
import { projectSplits } from '~/web/orchestration/fold';

/** Each linked instance's idle orchestrators, whose runs here fold under them. */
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

/** The linked instances' tickets and chats, sorted into the same lists as this one's. */
export const useLinkedItems = () => {
  const now = useAnsweredNow();

  return priorityItems({ tickets: remoteItems(now) });
};

/**
 * The linked instances' splits whose runs here work in a project, each with that project, so it
 * shows there with its runs under it.
 */
export const useLinkedSplits = (chats: readonly Ticket[]) => {
  const now = useAnsweredNow();

  return projectSplits(remoteSplits(now), chats);
};
