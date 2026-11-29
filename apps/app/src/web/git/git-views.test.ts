import { expect, test } from 'bun:test';

import { gitViewPath, parseGitView } from './git-views';
import type { GitView } from './git-views';

test('each view reads back from its tab path, a nested file path included', () => {
  const views: GitView[] = [
    { kind: 'graph' },
    { kind: 'commit', id: 'a'.repeat(40) },
    { kind: 'commit', id: 'b'.repeat(64) },
    { kind: 'change', side: 'unstaged', path: 'src/checkout/cart/cart-cache.ts' },
  ];

  expect(views.map((view) => parseGitView(gitViewPath(view)))).toEqual(views);
});

test("a file's own path is never taken for a view", () => {
  expect(parseGitView('git/graph')).toBeUndefined();
  expect(parseGitView('/git/commit/not-a-sha')).toBeUndefined();
});
