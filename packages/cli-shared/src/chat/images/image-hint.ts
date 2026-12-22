import { draftKeyOf } from '../screen/store';
import type { ChatState } from '../screen/store';
import type { Hint } from '../window/Hints';

export const imageHint = (state: ChatState): Hint[] => {
  const key = draftKeyOf(state);
  const attached = state.images[key]?.length && !state.drafts[key];

  return attached
    ? [
        {
          key: 'backspace',
          label: 'Remove image',
          run: () => state.changeImages(key, (images) => images.slice(0, -1)),
        },
      ]
    : [];
};
