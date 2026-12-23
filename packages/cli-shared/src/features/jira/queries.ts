import { skipToken, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { resultData } from '@visor/cli-shared/result';

export const JIRA_ISSUES_KEY = ['jira-issues'] as const;

const FRESH_MS = 60_000;

export const useJiraIssues = () => {
  const { jira } = useApp().definition;

  return useQuery({
    queryKey: JIRA_ISSUES_KEY,
    queryFn: jira ? async () => resultData(await jira.issues()) : skipToken,
    staleTime: FRESH_MS,
  });
};
