import { useApp } from '@visor/cli-shared/app/context';
import { itemQuery, resultQuery } from '@visor/cli-shared/query-client';

export const githubKey = (repo?: string) => (repo ? ['github', repo] : ['github']);

export const useGithubQueries = () => {
  const {
    github,
    definition: { githubRepo },
  } = useApp();

  return {
    here: () => ({
      ...resultQuery([...githubKey(), 'here', githubRepo], () => github.repository(githubRepo)),
      staleTime: Infinity,
    }),
    repositories: () => resultQuery([...githubKey(), 'repositories'], github.repositories),
    mergeMethod: (repo: string) =>
      itemQuery({
        key: [...githubKey(repo), 'merge-method'],
        read: () => github.mergeMethod(repo),
      }),
    mine: (repo: string) =>
      itemQuery({ key: [...githubKey(repo), 'mine'], read: () => github.mine(repo) }),
    reviews: (repo: string) =>
      itemQuery({ key: [...githubKey(repo), 'reviews'], read: () => github.reviews(repo) }),
    runs: (repo: string) =>
      itemQuery({ key: [...githubKey(repo), 'runs'], read: () => github.runs(repo) }),
    branchPulls: (repo: string, branches: readonly string[]) =>
      itemQuery({
        key: [...githubKey(repo), 'branch-pulls', branches],
        read: () => github.branchPulls(repo, branches),
      }),
    pull: (repo: string, number: number, passing: boolean) =>
      itemQuery({
        key: [...githubKey(repo), 'pull', number],
        read: () => github.pull(number, repo),
        passing,
      }),
    diff: (repo: string, number: number) =>
      itemQuery({
        key: [...githubKey(repo), 'diff', number],
        read: () => github.diff(number, repo),
      }),
    jobs: (repo: string, run: number) =>
      itemQuery({
        key: [...githubKey(repo), 'jobs', run],
        read: () => github.jobs(run, repo),
        passing: true,
      }),
    log: (repo: string, job: number) =>
      itemQuery({ key: [...githubKey(repo), 'log', job], read: () => github.log(job, repo) }),
  };
};
