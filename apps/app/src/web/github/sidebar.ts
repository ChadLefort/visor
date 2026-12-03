import { pullId, uniquePulls } from '@visor/shared/github/github';
import type { GithubPull, GithubPulls } from '@visor/shared/github/github';
import { GITHUB_LIST_FILTERS } from '@visor/shared/github/pull-lists';

import { applyFilter, countFilters, includesText } from '~/web/shared/filters/filters';
import type { FilterDef } from '~/web/shared/filters/filters';

export const githubSidebar = (
  data: GithubPulls | undefined,
  current: GithubPull | undefined,
  query: string,
  filter: readonly string[],
  covered: ReadonlySet<string> = new Set(),
  viewing?: string,
) => {
  const pulls = uniquePulls([
    ...(data?.authored ?? []),
    ...(data?.reviewing ?? []),
    ...(current ? [current] : []),
  ]);

  const repositories = [...new Set(pulls.map((pull) => pull.repository))];
  const authored = new Set(data?.authored.map(pullId));
  const reviewing = new Set(data?.reviewing.map(pullId));

  const filters: FilterDef<GithubPull>[] = [
    { id: 'mine', label: 'Your PRs', test: (pull) => authored.has(pullId(pull)) },
    { id: 'review', label: 'Review requests', test: (pull) => reviewing.has(pullId(pull)) },
    ...GITHUB_LIST_FILTERS.authored.map((def) => ({ ...def, group: 'State' })),
    ...repositories.map((repository) => ({
      id: `repo:${repository}`,
      label: repository,
      group: 'Repository',
      test: (pull: GithubPull) => pull.repository === repository,
    })),
  ];

  const typed = pulls.filter((pull) =>
    includesText(query, pull.title, pull.repository, `#${pull.number}`, pull.branch, pull.author),
  );

  const chosen = filter.filter((id) => filters.some((item) => item.id === id));
  const looking = Boolean(query.trim()) || chosen.length > 0;

  const visible = applyFilter(filters, typed, chosen).filter(
    (pull) => looking || pullId(pull) === viewing || !covered.has(pullId(pull)),
  );

  return {
    total: typed.length,
    options: countFilters(filters, typed),
    chosen,
    groups: repositories
      .map((repository) => ({
        repository,
        pulls: visible.filter((pull) => pull.repository === repository),
      }))
      .filter((group) => group.pulls.length > 0),
  };
};
