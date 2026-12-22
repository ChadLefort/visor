import type { FileMention } from '@visor/shared/code/file-mentions';

import { joinDrafts, NO_IMAGES } from './drafts';
import type { ChatStore } from './store';

export type Outgoing = ReturnType<typeof outgoing>;

type Letter = { text: string; files: readonly FileMention[] };

export const outgoing = (store: ChatStore, to: string, { text, files }: Letter) => {
  let taken = NO_IMAGES;

  return {
    images: () => {
      const { images, changeImages } = store.getState();

      taken = images[to] ?? NO_IMAGES;
      changeImages(to, () => NO_IMAGES);

      return taken.map(({ image }) => image);
    },
    giveBack: () => {
      const { drafts, draft, attach, changeImages } = store.getState();

      draft(to, joinDrafts(text, drafts[to]));

      for (const file of files) attach(to, file);

      changeImages(to, (current) => [...taken, ...current]);
    },
  };
};
