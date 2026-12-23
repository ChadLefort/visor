import type { Hint } from '@visor/cli-shared/components/Hints';

import { draftKeyOf } from '../screen/store';
import type { ChatState } from '../screen/store';

export const stashHint = (state: ChatState): Hint[] => {
  const draftKey = draftKeyOf(state);

  return state.stashes[draftKey] || state.stashedAttachments[draftKey]?.length
    ? [{ key: 'alt+s', label: 'Bring back draft', run: () => state.stash(draftKey) }]
    : [];
};
