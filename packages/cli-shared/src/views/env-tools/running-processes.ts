import { queryOptions } from '@tanstack/react-query';
import { getRunningProcesses } from '@visor/cli-shared/process/process';

const RUNNING_PROCESSES_KEY = ['running-processes'] as const;

export const runningProcessesQuery = (matchers: Parameters<typeof getRunningProcesses>[0]) =>
  queryOptions({
    queryKey: [...RUNNING_PROCESSES_KEY, matchers],
    queryFn: () => getRunningProcesses(matchers),
  });
