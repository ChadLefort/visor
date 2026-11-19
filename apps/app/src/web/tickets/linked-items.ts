import type { LinkedItem, LinkedNow, LinkMember } from '@visor/shared/link';
import type { Ticket } from '@visor/shared/types';

import { useLinkedNow } from '@/web/instances/useInstances';

import { priorityItems } from './filters';

export type RemoteItem = LinkedItem & { instance: LinkMember } & Pick<Ticket, 'runsWaiting'>;

// The runs that wait on the owner, as the orchestrator's own instance keeps them, so it shows in
// Needs you here for them as it does there.
const runsWaiting = ({ runs }: LinkedItem): Pick<Ticket, 'runsWaiting'> => {
  const waiting = (runs ?? []).flatMap(({ key, title, state, waiting: kind, instance }) =>
    state === 'waiting'
      ? [{ key, summary: title, kind: kind ?? 'question', ...(instance ? { instance } : {}) }]
      : [],
  );

  return waiting.length ? { runsWaiting: waiting } : {};
};

/** What each linked instance has on, as this one lists it. */
export const remoteItems = (now: LinkedNow) =>
  now.flatMap(({ instance, items }) =>
    items.map((item): RemoteItem => ({ ...item, instance, ...runsWaiting(item) })),
  );

/** Each linked instance's orchestrators that aren't on now, whose runs here fold under them. */
const remoteSplits = (now: LinkedNow) =>
  now.flatMap(({ instance, splits = [] }) =>
    splits.map((item): RemoteItem => ({ ...item, instance })),
  );

/**
 * The linked instances' tickets and chats, sorted into the same lists as this one's, and their
 * splits, which show where their runs here would.
 */
export const useLinkedItems = () => {
  const query = useLinkedNow();
  const now = query.isError ? [] : (query.data ?? []);

  return { ...priorityItems({ tickets: remoteItems(now) }), splits: remoteSplits(now) };
};
