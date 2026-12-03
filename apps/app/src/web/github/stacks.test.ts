import { expect, it } from 'bun:test';

import { GithubPullSchema } from '@visor/shared/github/github';
import * as z from 'zod/mini';

import cases from './stack-entries.fixtures.json';
import { stackEntries } from './stacks';

const shape = (entries: ReturnType<typeof stackEntries>) =>
  entries.map((entry) =>
    entry.kind === 'pull'
      ? { pull: entry.pull.number }
      : {
          stack: entry.number,
          size: entry.size,
          pulls: entry.pulls.map((pull) => pull.number),
          checks: entry.checks,
          attention: entry.attention,
        },
  );

for (const { name, pulls, entries } of cases.cases) {
  it(name, () => {
    const gathered: unknown = shape(stackEntries(z.parse(z.array(GithubPullSchema), pulls)));

    expect(gathered).toEqual(entries);
  });
}
