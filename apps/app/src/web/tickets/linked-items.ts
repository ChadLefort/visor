import type { LinkedItem, LinkMember } from '@visor/shared/link';

import { useLinkedNow } from '@/web/instances/useInstances';

import { priorityItems } from './filters';

export type RemoteItem = LinkedItem & { instance: LinkMember };

/** The linked instances' tickets and chats, sorted into the same lists as this one's. */
export const useLinkedItems = () => {
  const query = useLinkedNow();

  const tickets = (query.isError ? [] : (query.data ?? [])).flatMap(({ instance, items }) =>
    items.map((item): RemoteItem => ({ ...item, instance })),
  );

  return priorityItems({ tickets });
};
