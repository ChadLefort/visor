import type { fetchJobLog } from '@visor/cli-shared/features/github/api';

export const getGithubLogError = ({
  error,
  data,
}: {
  error: Error | null | undefined;
  data: Awaited<ReturnType<typeof fetchJobLog>> | null;
}) => error?.message ?? (data && !data.ok ? data.error : 'Unknown error');
