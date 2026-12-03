import { expect, test } from 'bun:test';

import { GithubReviewerSchema } from './github';
import { reviewerSelection } from './reviewers';
import cases from './reviewers.fixtures.json';

for (const { name, reviewers, author, chosen, taken } of cases) {
  test(name, () => {
    expect(
      reviewerSelection(
        reviewers.map((reviewer) => GithubReviewerSchema.parse(reviewer)),
        author,
      ),
    ).toEqual({ chosen: new Set(chosen), taken: new Set(taken) });
  });
}
