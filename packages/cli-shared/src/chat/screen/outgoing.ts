import type { FileMention } from '@visor/shared/code/file-mentions';

import { joinAttached, NOTHING_ATTACHED, withAttached } from '../attached/attached';
import type { DraftImage } from '../images/draft-image';
import { boxFilled, imagesWith, joinDrafts, NO_IMAGES } from './drafts';
import type { ChatState, ChatStore } from './store';

export type Outgoing = ReturnType<typeof outgoing>;

type Letter = { text: string; files: readonly FileMention[]; carries?: true };

const sameImages = (one: readonly DraftImage[], two: readonly DraftImage[]) =>
  one.length === two.length && one.every(({ id }, index) => id === two[index]?.id);

export const hasDraft = (state: ChatState, to: string) => {
  const { quote, comments } = state.attached[to] ?? NOTHING_ATTACHED;

  return boxFilled(state, to) || Boolean(quote ?? comments.length);
};

export const outgoing = (store: ChatStore, to: string, { text, files, carries }: Letter) => {
  let images = NO_IMAGES;
  let attached = NOTHING_ATTACHED;
  let sent: { content: string; requestId: string } | undefined;

  return {
    take: () => {
      const state = store.getState();
      const before = state.unsent[to];
      const waiting = (carries && state.attached[to]) || NOTHING_ATTACHED;
      const content = withAttached(text, waiting);

      attached = waiting;
      images = imagesWith(text, state.images[to]);

      const unchanged = before?.content === content && sameImages(before.images, images);

      sent = { content, requestId: unchanged ? before.requestId : crypto.randomUUID() };

      if (images.length) state.changeImages(to, () => NO_IMAGES);

      if (carries) state.changeAttached(to, () => NOTHING_ATTACHED);

      state.keepUnsent(to);
      state.toLatest();

      return { ...sent, images: images.map(({ image }) => image) };
    },
    giveBack: () => {
      const { drafts, draft, attach, changeImages, changeAttached, keepUnsent } = store.getState();

      draft(to, joinDrafts(text, drafts[to]));

      for (const file of files) attach(to, file);

      changeImages(to, (current) => [...images, ...current]);
      changeAttached(to, (current) => joinAttached(attached, current));

      if (sent) keepUnsent(to, { text, images, ...sent });
    },
  };
};
