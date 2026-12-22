import { mentionedFiles } from '@visor/shared/composer/mention-options';

import { joinAttached, NOTHING_ATTACHED, withAttached } from '../attached/attached';
import { filesOf, imagesOf, NO_ATTACHMENTS } from '../images/attachments';
import type { Attachment } from '../images/attachments';
import { attachmentsWith, boxFilled, joinDrafts } from './drafts';
import type { ChatState, ChatStore } from './store';

export type Outgoing = ReturnType<typeof outgoing>;

type Letter = { text: string; carries?: true };

const sameAttachments = (one: readonly Attachment[], two: readonly Attachment[]) =>
  one.length === two.length && one.every(({ id }, index) => id === two[index]?.id);

export const hasDraft = (state: ChatState, to: string) => {
  const { quote, comments } = state.attached[to] ?? NOTHING_ATTACHED;

  return (
    boxFilled(state, to) ||
    Boolean(state.uploading[to]?.length) ||
    Boolean(quote ?? comments.length)
  );
};

export const outgoing = (store: ChatStore, to: string, { text, carries }: Letter) => {
  const fileMentions = mentionedFiles(text, store.getState().files[to] ?? []);
  let attachments = NO_ATTACHMENTS;
  let attached = NOTHING_ATTACHED;
  let sent: { content: string; requestId: string } | undefined;

  return {
    take: (words = text) => {
      const state = store.getState();
      const before = state.unsent[to];
      const taken = attachmentsWith(text, state.attachments[to]);
      const waiting = (carries && state.attached[to]) || NOTHING_ATTACHED;
      const content = withAttached(words, waiting, filesOf(taken));

      attached = waiting;
      attachments = taken;

      const unchanged = before?.content === content && sameAttachments(before.attachments, taken);

      sent = { content, requestId: unchanged ? before.requestId : crypto.randomUUID() };

      if (taken.length) state.changeAttachments(to, () => NO_ATTACHMENTS);

      if (carries) state.changeAttached(to, () => NOTHING_ATTACHED);

      state.keepUnsent(to);
      state.toLatest();

      return { ...sent, fileMentions, images: imagesOf(taken).map(({ image }) => image) };
    },
    giveBack: () => {
      const { drafts, draft, attach, changeAttachments, changeAttached, keepUnsent } =
        store.getState();

      draft(to, joinDrafts(text, drafts[to]));

      for (const file of fileMentions) attach(to, file);

      changeAttachments(to, (current) => [...attachments, ...current]);
      changeAttached(to, (current) => joinAttached(attached, current));

      if (sent) keepUnsent(to, { text, attachments, ...sent });
    },
  };
};
