import { isRemote } from '@visor/shared/needs-you/listed-needs';
import type { AttentionItem, Need } from '@visor/shared/needs-you/listed-needs';
import { needPage } from '@visor/shared/needs-you/needs-you';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import { remotePlace, waitingPlace } from '@visor/shared/needs-you/remote-place';

import { useOpenTarget } from '../links/useOpenTarget';
import { useLinked } from '../runs/useInstances';
import { useOpenThere } from '../runs/useOpenThere';
import { useChatStore } from '../screen/store';

export const useOpenNeed = () => {
  const store = useChatStore();
  const openTarget = useOpenTarget();
  const openThere = useOpenThere();
  const { others } = useLinked(true);

  const placeOf = (item: AttentionItem) => {
    if (isRemote(item)) return remotePlace(item, (url) => others.some((each) => each.url === url));

    return item.remoteWaiting && waitingPlace(item.remoteWaiting);
  };

  const openItem = (item: AttentionItem) => {
    const place = placeOf(item);

    if (place?.instance.url) void openThere(place.instance, place.page);
    else store.getState().openChat(item.remoteWaiting?.chat.key ?? item.key);
  };

  const openNeed = ({ target, instance }: NeedsYouItem) => {
    if (instance) void openThere(instance, needPage(target));
    else openTarget(target);
  };

  return (need: Need) => (need.kind === 'item' ? openItem(need.item) : openNeed(need.need));
};
