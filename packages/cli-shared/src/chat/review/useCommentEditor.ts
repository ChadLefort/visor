import { useToast } from '@visor/cli-shared/components/Toast';
import { MAX_REVIEW_TEXT } from '@visor/shared/code/comments';
import type { CodeComment } from '@visor/shared/code/comments';
import { commentChipLabel } from '@visor/shared/code/review';

import type { Editor } from '../conversation/editor';
import { useChat } from '../screen/store';

export const useCommentEditor = (key: string) => {
  const { toast } = useToast();
  const saveComment = useChat((state) => state.saveComment);

  return (on: CodeComment): Editor => ({
    label: `Comment on ${commentChipLabel(on)}`,
    tip: 'It goes with your next message.',
    placeholder: 'What should change here?',
    save: (note) => {
      if (note.length > MAX_REVIEW_TEXT) {
        toast(`Keep a comment under ${MAX_REVIEW_TEXT} characters.`, 'error');

        return false;
      }

      saveComment(key, { ...on, note });

      return true;
    },
  });
};
