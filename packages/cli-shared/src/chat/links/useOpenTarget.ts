import { needHref } from '@visor/shared/needs-you/needs-you';
import type { NeedsYouTarget } from '@visor/shared/needs-you/needs-you';

import { useChatStore } from '../screen/store';
import { useBrowse } from './useBrowse';

export const useOpenTarget = () => {
  const store = useChatStore();
  const browse = useBrowse();

  return (target: NeedsYouTarget) => {
    if (target.kind === 'jira') store.getState().open('work', target.key);
    else if (target.kind === 'todo') store.getState().open('work', target.id);
    else browse(needHref(target));
  };
};
