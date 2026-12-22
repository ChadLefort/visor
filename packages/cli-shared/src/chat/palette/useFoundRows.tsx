import { useWorkItems } from '@visor/cli-shared/features/work/useWorkItems';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { GithubPullSchema } from '@visor/shared/github/github';
import { JiraIssueSchema } from '@visor/shared/jira/jira-panel';
import type { ViewId } from '@visor/shared/navigation/views';
import { archivedGroups } from '@visor/shared/palette/palette-entries';
import { SEARCH_MIN, SEARCH_WAIT } from '@visor/shared/search';
import * as z from 'zod/mini';

import { useSearch } from '../backend/useSearch';
import { useViewShown } from '../backend/useViewShown';
import { useOpenTarget } from '../links/useOpenTarget';
import { ChatMark } from '../needs/ChatMark';
import { useChat } from '../screen/store';
import { archivedAnswer } from './archived';

const IssuesSchema = z.array(JiraIssueSchema);
const PullsSchema = z.array(GithubPullSchema);

const useFound = <T,>(path: string | undefined, schema: z.ZodMiniType<T[]>) => {
  const {
    data = [],
    isFetching,
    isPlaceholderData,
  } = useSearch({
    path,
    schema,
    wait: SEARCH_WAIT,
  });

  return { items: data, isFetching, isOld: isPlaceholderData };
};

const useFoundItems = (query: string) => {
  const shown = useViewShown();
  const typed = query.trim();
  const searches = typed.length >= SEARCH_MIN;

  const inView = (id: ViewId, path: string) =>
    searches && shown(id) ? withQuery(path, { q: typed }) : undefined;

  const { path, schema } = archivedAnswer({ q: typed });
  const archived = useSearch({ path: typed ? path : undefined, schema, wait: SEARCH_WAIT });
  const issues = useFound(inView('jira', API_PATHS.searchJira), IssuesSchema);
  const pulls = useFound(inView('github', API_PATHS.searchPulls), PullsSchema);

  return {
    archived: { items: archived.data?.items ?? [], isOld: archived.isPlaceholderData },
    issues,
    pulls,
    searching: archived.isFetching || issues.isFetching || pulls.isFetching,
  };
};

export const useFoundRows = (query: string) => {
  const { issueItem, pullItem } = useWorkItems();
  const openTarget = useOpenTarget();
  const openChat = useChat((state) => state.openChat);
  const { archived, issues, pulls, searching } = useFoundItems(query);

  return {
    searching,
    archived: archivedGroups(archived.items).flatMap(({ title, entries }) =>
      entries.map(({ item, ...entry }): PickerItem => ({
        ...entry,
        isOld: archived.isOld,
        group: title,
        mark: <ChatMark ticket={item} />,
        run: () => openChat(item.key),
      })),
    ),
    elsewhere: [
      ...issues.items.map((issue) => ({
        ...issueItem(issue, () => openTarget({ kind: 'jira', key: issue.key })),
        isOld: issues.isOld,
      })),
      ...pulls.items.map((pull) => {
        const { repository, number } = pull;

        return {
          ...pullItem(pull, () => openTarget({ kind: 'pull', repository, number })),
          isOld: pulls.isOld,
        };
      }),
    ],
  };
};
