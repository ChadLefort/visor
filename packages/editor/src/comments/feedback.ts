import { getFiletypeFromFileName } from '@pierre/diffs';
import { feedbackWriter } from '@visor/shared/code/feedback';

export const { feedbackMessage, formatReview, snippetMessage } =
  feedbackWriter(getFiletypeFromFileName);
