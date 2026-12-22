import { useToast } from '@visor/cli-shared/components/Toast';
import type { Ticket } from '@visor/shared/chats/ticket';
import { MAX_REVIEW_TEXT } from '@visor/shared/code/comments';
import { conversationDirectory } from '@visor/shared/code/file-mentions';
import { commentChipLabel } from '@visor/shared/code/review';

import type { Editor } from '../conversation/editor';
import { draftKeyOf, useChatStore } from '../screen/store';
import type { CommentEditing } from '../screen/store';
import { useSendComments } from '../threads/useSendComments';

export const useCommentEditor = (ticket: Ticket) => {
  const { toast } = useToast();
  const store = useChatStore();
  const send = useSendComments(conversationDirectory(ticket));

  const ifFits = (note: string, use: () => void) => {
    const fits = note.length <= MAX_REVIEW_TEXT;

    if (fits) use();
    else toast(`Keep a comment under ${MAX_REVIEW_TEXT} characters.`, 'error');

    return fits;
  };

  return {
    comment: ({ on, to }: CommentEditing): Editor => {
      const save = (note: string) =>
        ifFits(note, () => store.getState().saveComment(to.key, { ...on, note }));

      const sendNow = () => {
        const state = store.getState();
        const note = state.drafts[draftKeyOf(state)]?.trim();

        if (!note || !save(note)) return;

        state.edit();
        send(to);
      };

      return {
        label: `${on.replyTo ? 'Reply' : 'Comment'} on ${commentChipLabel(on)}`,
        tip: `Send to ${to.summary}`,
        placeholder: on.replyTo ? 'Reply...' : 'What should change here?',
        verb: 'Add to next message',
        keys: [{ key: 'ctrl+o', label: 'Send now', run: sendNow }],
        save,
      };
    },
    review: {
      label: 'Send review to Visor',
      tip: 'Every comment that waits goes with it.',
      placeholder: 'Overall note (optional)',
      verb: 'Send review',
      blank: true,
      save: (note: string) => ifFits(note, () => send(ticket, note)),
    },
  };
};
