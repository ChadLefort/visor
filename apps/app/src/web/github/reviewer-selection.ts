import { GithubReviewerChangeSchema } from '@visor/shared/github/github';
import type { GithubReviewer } from '@visor/shared/github/github';
import * as z from 'zod/mini';

export const reviewerSelection = (reviewers: GithubReviewer[], author: string) => {
  const chosen = new Set<string>();
  const taken = new Set([author]);

  for (const reviewer of reviewers) {
    if (reviewer.state === 'requested' && !reviewer.team) {
      chosen.add(reviewer.login);
    } else {
      taken.add(reviewer.login);
    }
  }

  return { chosen, taken };
};

export const ReviewerPickSchema = z.object({
  change: GithubReviewerChangeSchema,
  avatar: z.optional(z.string()),
});

export type ReviewerPick = z.infer<typeof ReviewerPickSchema>;

// The reviewers as they'll be once a change lands. Asking again puts someone back to owing a review
// where they stand in the list; taking a request back drops them, as GitHub's own list does.
const applyPick = (reviewers: GithubReviewer[], { change, avatar }: ReviewerPick) => {
  const { action, login, team } = change;
  const found = reviewers.some((reviewer) => reviewer.login === login);

  if (action === 'remove') return reviewers.filter((reviewer) => reviewer.login !== login);

  if (found) {
    return reviewers.map((reviewer) =>
      reviewer.login === login ? { ...reviewer, state: 'requested' as const } : reviewer,
    );
  }

  return [
    ...reviewers,
    {
      login,
      state: 'requested' as const,
      ...(avatar ? { avatar } : {}),
      ...(team ? { team } : {}),
    },
  ];
};

export const applyReviewerPicks = (reviewers: GithubReviewer[], picks: ReviewerPick[]) =>
  picks.reduce(applyPick, reviewers);
