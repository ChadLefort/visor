import type { LinkedNow } from '@visor/shared/link';
import { priorityItems, type RemoteItem, remoteItems } from '@visor/shared/priority';
import type { Ticket } from '@visor/shared/types';

import { useLinkedNow } from '@/web/instances/useInstances';
import { projectSplits } from '@/web/orchestration/fold';

/** Each linked instance's idle orchestrators, whose runs here fold under them. */
const remoteSplits = (now: LinkedNow) =>
  now.flatMap(({ instance, splits = [] }) =>
    splits.map((item): RemoteItem => ({ ...item, instance })),
  );

const useAnsweredNow = () => {
  const query = useLinkedNow();

  return query.isError ? [] : (query.data ?? []);
};

/** The linked instances' tickets and chats, sorted into the same lists as this one's. */
export const useLinkedItems = () => priorityItems({ tickets: remoteItems(useAnsweredNow()) });

/**
 * The linked instances' splits whose runs here work in a project, each with that project, so it
 * shows there with its runs under it.
 */
export const useLinkedSplits = (chats: readonly Ticket[]) =>
  projectSplits(remoteSplits(useAnsweredNow()), chats);
