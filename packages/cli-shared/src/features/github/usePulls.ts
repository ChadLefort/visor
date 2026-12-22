import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';

import { useGithubQueries } from './queries';

export const usePulls = () => {
  const queries = useGithubQueries();
  const { data: repo, error: lost } = useQuery(queries.here(useApp().definition.githubRepo));
  const enabled = repo !== undefined;
  const mine = useQuery({ ...queries.mine(repo ?? ''), enabled });
  const reviews = useQuery({ ...queries.reviews(repo ?? ''), enabled });

  return {
    lost: lost !== null,
    error: mine.error ?? reviews.error,
    pulls: mine.data &&
      reviews.data && {
        login: '',
        authored: mine.data.map(({ pull }) => pull),
        reviewing: reviews.data.map(({ pull }) => pull),
      },
  };
};
