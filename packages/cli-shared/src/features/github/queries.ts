import { useApp } from '@visor/cli-shared/app/context';
import { itemQuery, resultQuery } from '@visor/cli-shared/query-client';
import type { Result } from '@visor/cli-shared/result';

export const githubKey = (repo?: string) => (repo ? ['github', repo] : ['github']);

const item = <T>(
  repo: string,
  key: readonly unknown[],
  read: () => Promise<Result<T>>,
  passing?: boolean,
) => itemQuery({ key: [...githubKey(repo), ...key], read, passing });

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
    mergeMethod: (repo: string) => item(repo, ['merge-method'], () => github.mergeMethod(repo)),
    mine: (repo: string) => item(repo, ['mine'], () => github.mine(repo)),
    reviews: (repo: string) => item(repo, ['reviews'], () => github.reviews(repo)),
    runs: (repo: string) => item(repo, ['runs'], () => github.runs(repo)),
    branchPulls: (repo: string, branches: readonly string[]) =>
      item(repo, ['branch-pulls', branches], () => github.branchPulls(repo, branches)),
    pull: (repo: string, number: number, passing: boolean) =>
      item(repo, ['pull', number], () => github.pull(number, repo), passing),
    diff: (repo: string, number: number) =>
      item(repo, ['diff', number], () => github.diff(number, repo)),
    jobs: (repo: string, run: number) =>
      item(repo, ['jobs', run], () => github.jobs(run, repo), true),
    log: (repo: string, job: number) => item(repo, ['log', job], () => github.log(job, repo)),
  };
};
