import type { GithubPull, GithubRun } from './github';

export const PULL_FILTERS = {
  authored: [
    { id: 'attention', label: 'Needs attention' },
    { id: 'waiting', label: 'Waiting' },
    { id: 'ready', label: 'Ready' },
    { id: 'draft', label: 'Drafts' },
  ],
  history: [
    { id: 'merged', label: 'Merged' },
    { id: 'closed', label: 'Closed' },
  ],
  review: [
    { id: 'ready', label: 'Ready to review' },
    { id: 'attention', label: 'Needs work' },
  ],
  runs: [
    { id: 'failed', label: 'Failed' },
    { id: 'running', label: 'Running' },
    { id: 'passed', label: 'Passed' },
  ],
} as const;

type Filter<T> = { id: string; label: string; test: (item: T) => boolean };

const filtersOn = <T>(
  words: readonly { id: string; label: string }[],
  value: (item: T) => string,
) => words.map((word): Filter<T> => ({ ...word, test: (item) => value(item) === word.id }));

export const GITHUB_LIST_FILTERS = {
  authored: filtersOn<GithubPull>(PULL_FILTERS.authored, (pull) => pull.standing),
  history: filtersOn<GithubPull>(PULL_FILTERS.history, (pull) => pull.state),
  review: filtersOn<GithubPull>(PULL_FILTERS.review, (pull) => pull.reviewStanding),
  runs: filtersOn<GithubRun>(PULL_FILTERS.runs, (run) => run.state),
};

type Listed = { repository: string; workflow?: string; labels?: { name: string }[] };

export type ListChoice = {
  show: readonly string[];
  repositories: readonly string[];
  workflows: readonly string[];
  labels: readonly string[];
};

const labelNames = (item: Listed) => (item.labels ?? []).map(({ name }) => name);

const counted = (names: string[]) => {
  const counts = new Map<string, number>();

  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);

  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));
};

export const narrowList = <T extends Listed>(
  items: readonly T[],
  filters: readonly Filter<T>[],
  { show, repositories, workflows, labels }: ListChoice,
) => {
  const inRepository = items.filter(
    (item) => !repositories.length || repositories.includes(item.repository),
  );

  const inWorkflow = inRepository.filter(
    (item) =>
      !workflows.length || (item.workflow !== undefined && workflows.includes(item.workflow)),
  );

  const inLabel = inWorkflow.filter(
    (item) => !labels.length || labelNames(item).some((name) => labels.includes(name)),
  );

  const chosen = filters.filter(({ id }) => show.includes(id));

  return {
    shown: chosen.length
      ? inLabel.filter((item) => chosen.some(({ test }) => test(item)))
      : inLabel,
    counts: Object.fromEntries(filters.map(({ id, test }) => [id, inLabel.filter(test).length])),
    total: inLabel.length,
    repositories: counted(items.map(({ repository }) => repository)),
    workflows: counted(inRepository.flatMap(({ workflow }) => workflow ?? [])),
    labels: counted(inWorkflow.flatMap(labelNames)),
  };
};
