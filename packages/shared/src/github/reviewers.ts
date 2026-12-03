import type { GithubReviewer } from './github';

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
