import { type GithubPull, type GithubPulls, pullId, uniquePulls } from '@visor/shared/github';

import {
  applyFilter,
  countFilters,
  type FilterDef,
  includesText,
} from '@/web/shared/filters/filters';

import { AUTHORED_FILTERS } from './filters';

export const githubSidebar = (
  data: GithubPulls | undefined,
  current: GithubPull | undefined,
  query: string,
  filter: readonly string[],
  /** Pull requests a Needs you row already shows, by `pullId`. */
  covered: ReadonlySet<string> = new Set(),
  /** The pull request open in the main view. */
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

  // Lists, states and repositories narrow each other, like your PRs that need attention.
  const filters: FilterDef<GithubPull>[] = [
    { id: 'mine', label: 'Your PRs', test: (pull) => authored.has(pullId(pull)) },
    { id: 'review', label: 'Review requests', test: (pull) => reviewing.has(pullId(pull)) },
    ...AUTHORED_FILTERS.map((def) => ({ ...def, group: 'State' })),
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

  // Unsearched, Needs you's rows show their own PRs, though the one open here keeps its place.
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
