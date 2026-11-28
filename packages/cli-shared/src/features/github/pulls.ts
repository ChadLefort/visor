import type { Result } from '@visor/cli-shared/types/result';
import type { GithubPulls } from '@visor/shared/github';

import { fetchMyPRs, fetchReviewRequests } from './api';

/** The owner's open pull requests and review requests in one repository. */
export const fetchNeedsYouPulls = async (repository: string): Promise<Result<GithubPulls>> => {
  const [authored, reviewing] = await Promise.all([
    fetchMyPRs(repository),
    fetchReviewRequests(repository),
  ]);

  if (!authored.ok) return authored;

  if (!reviewing.ok) return reviewing;

  return {
    ok: true,
    data: {
      login: '',
      authored: authored.data.map(({ pull }) => pull),
      reviewing: reviewing.data.map(({ pull }) => pull),
    },
  };
};
