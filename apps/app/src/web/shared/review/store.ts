import { CodeCommentSchema } from '@visor/shared/code/comments';
import { keptViewed, REVIEW_STORAGE_KEY, withViewed } from '@visor/shared/git/viewed-files';
import { latest, persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';

const ReviewDraftSchema = z.object({
  note: z.string(),
  comments: z.array(CodeCommentSchema),
  head: z.optional(z.string()),
});

/** `head`: for a pull request, the commit its comments were written against. */
export type ReviewDraft = z.infer<typeof ReviewDraftSchema>;

const ReviewSchema = z.object({
  viewed: z.array(z.string()),
  drafts: z.record(z.string(), ReviewDraftSchema),
});

export const review = persistedStore<z.infer<typeof ReviewSchema>>({
  key: REVIEW_STORAGE_KEY,
  defaults: { viewed: [], drafts: {} },
  schema: z.partial(ReviewSchema),
});

export const readViewed = () => review.getState().viewed;

export const saveViewedMark = (fingerprint: string, value: boolean) => {
  const viewed = keptViewed(withViewed(latest(review).viewed, fingerprint, value));

  review.setState({ viewed });

  return viewed;
};
