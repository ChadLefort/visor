import type { FileMention } from '@visor/shared/code/file-mentions';

import type { DraftImage } from '../images/draft-image';
import { imagesWith, joinDrafts, NO_IMAGES } from './drafts';
import type { ChatStore } from './store';

export type Outgoing = ReturnType<typeof outgoing>;

type Letter = { text: string; files: readonly FileMention[] };

const sameImages = (one: readonly DraftImage[], two: readonly DraftImage[]) =>
  one.length === two.length && one.every(({ id }, index) => id === two[index]?.id);

export const outgoing = (store: ChatStore, to: string, { text, files }: Letter) => {
  let taken = NO_IMAGES;
  let requestId: string | undefined;

  return {
    take: () => {
      const { images, unsent, changeImages, keepUnsent, toLatest } = store.getState();
      const before = unsent[to];

      taken = imagesWith(text, images[to]);
      requestId =
        before?.text === text && sameImages(before.images, taken)
          ? before.requestId
          : crypto.randomUUID();

      if (taken.length) changeImages(to, () => NO_IMAGES);

      keepUnsent(to);
      toLatest();

      return { images: taken.map(({ image }) => image), requestId };
    },
    giveBack: () => {
      const { drafts, draft, attach, changeImages, keepUnsent } = store.getState();

      draft(to, joinDrafts(text, drafts[to]));

      for (const file of files) attach(to, file);

      changeImages(to, (current) => [...taken, ...current]);

      if (requestId) keepUnsent(to, { text, images: taken, requestId });
    },
  };
};
