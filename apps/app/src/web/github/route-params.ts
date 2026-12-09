import { splitRepository } from '@visor/shared/github/github';

const repositoryRoute = (repository: string) => {
  const { owner, name } = splitRepository(repository);

  return { owner, repo: name };
};

export const pullRoute = (repository: string, number: number) => ({
  ...repositoryRoute(repository),
  number: String(number),
});

export const runRoute = (repository: string, id: number) => ({
  ...repositoryRoute(repository),
  id: String(id),
});
