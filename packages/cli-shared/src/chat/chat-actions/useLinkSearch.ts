import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { GithubPullSchema, GithubPullsSchema } from '@visor/shared/github/github';
import { JiraIssueSchema } from '@visor/shared/jira/jira-panel';
import { typedKey } from '@visor/shared/link-picker/link-groups';
import { SEARCH_MIN, SEARCH_WAIT, SUGGESTED } from '@visor/shared/search';
import * as z from 'zod/mini';

const IssuesSchema = z.array(JiraIssueSchema);
const PullsSchema = z.array(GithubPullSchema);

const MinePullsSchema = z.pipe(
  GithubPullsSchema,
  z.transform(({ authored }) => authored),
);

const useFound = <T>(path: string, schema: z.core.$ZodType<T[]>, wait: number) => {
  const { chats } = useApp();

  const { data, error, isPending } = useQuery({
    queryKey: ['chat', 'links', path],
    queryFn: async ({ signal }) => {
      await Bun.sleep(wait);
      signal.throwIfAborted();

      return chats.get(path, schema, signal);
    },
    staleTime: 60_000,
    retry: false,
  });

  return { items: data?.slice(0, SUGGESTED) ?? [], error, isPending };
};

const pullsPath = (term: string) => {
  if (!term) return '/api/github/pulls';

  const key = typedKey(term);

  return key
    ? `/api/github/tickets/${key}/pulls`
    : `/api/github/pulls/search?q=${encodeURIComponent(term)}`;
};

export const useLinkSearch = (query: string) => {
  const typed = query.trim();
  const term = typed.length < SEARCH_MIN ? '' : typed;
  const wait = term ? SEARCH_WAIT : 0;

  const issues = useFound(
    term ? `/api/jira/issues/search?q=${encodeURIComponent(term)}` : '/api/jira/issues/suggestions',
    IssuesSchema,
    wait,
  );

  const pulls = useFound(pullsPath(term), term ? PullsSchema : MinePullsSchema, wait);

  return {
    tickets: issues.items,
    pulls: pulls.items,
    searching: issues.isPending || pulls.isPending,
    error: issues.error ?? pulls.error,
  };
};
