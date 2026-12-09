import { expect, test } from 'bun:test';

import { GithubMergeStatusSchema, GithubPullDetailSchema, GithubPullSchema } from './github';
import { mergeParts, mergeReadiness, pullStatusActions } from './pull-merge';
import fixtures from './pull-merge.fixtures.json';

for (const { name, merge, pull, stack, parts, reason, skippable } of fixtures.readiness) {
  test(name, () => {
    const status = GithubMergeStatusSchema.parse(merge.status);

    const together = mergeParts(
      pull.number,
      stack && GithubPullDetailSchema.shape.stack.parse(stack),
    );

    expect(together.map((part) => part.number)).toEqual(parts);
    expect(mergeReadiness({ status, bypass: merge.bypass }, pull, together)).toEqual({
      reason: reason ?? undefined,
      skippable,
    });
  });
}

test('offers the status changes GitHub allows for its state', () => {
  for (const { state, draft, editable, actions } of fixtures.statusActions) {
    const facts = { state: GithubPullSchema.shape.state.parse(state), draft };

    expect<string[]>(pullStatusActions(facts, editable)).toEqual(actions);
  }
});
