import { useOpenLink } from '@visor/cli-shared/navigation/useOpenLink';
import type { NeedsYouTarget } from '@visor/shared/needs-you/needs-you';

import { useChatStore } from '../screen/store';

export const useOpenTarget = () => {
  const store = useChatStore();
  const openLink = useOpenLink();

  return (target: NeedsYouTarget) => {
    if (target.kind === 'jira') store.getState().open('work', target.key);
    else if (target.kind === 'todo') store.getState().open('work', target.id);
    else openLink(target);
  };
};
