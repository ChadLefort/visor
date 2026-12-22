import { providerColors, useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { GithubPullSchema } from '@visor/shared/github/github';
import { JiraIssueSchema } from '@visor/shared/jira/jira-panel';
import type { ViewId } from '@visor/shared/navigation/views';
import { archivedGroups, issueEntry, pullEntry } from '@visor/shared/palette/palette-entries';
import { SEARCH_MIN, SEARCH_WAIT } from '@visor/shared/search';
import * as z from 'zod/mini';

import { useSearch } from '../backend/useSearch';
import { useViewShown } from '../backend/useViewShown';
import { pullPage } from '../links/pages';
import { useBrowse } from '../links/useBrowse';
import { useChat } from '../screen/store';
import { ChatMark } from '../sidebar/ChatRow';
import { archivedAnswer } from './archived';
import type { PickerItem } from './Picker';

const IssuesSchema = z.array(JiraIssueSchema);
const PullsSchema = z.array(GithubPullSchema);

const useFound = <T,>(path: string | undefined, schema: z.ZodMiniType<T[]>) => {
  const { data, isFetching } = useSearch({ path, schema, wait: SEARCH_WAIT });

  return { items: path && data ? data : [], isFetching };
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
    archived: typed && archived.data ? archived.data.items : [],
    issues: issues.items,
    pulls: pulls.items,
    searching: archived.isFetching || issues.isFetching || pulls.isFetching,
  };
};

export const useFoundRows = (query: string) => {
  const hex = useHex();
  const browse = useBrowse();
  const openChat = useChat((state) => state.openChat);
  const open = useChat((state) => state.open);
  const { archived, issues, pulls, searching } = useFoundItems(query);

  return {
    searching,
    archived: archivedGroups(archived).flatMap(({ title, entries }) =>
      entries.map(({ item, ...entry }): PickerItem => ({
        ...entry,
        group: title,
        mark: <ChatMark ticket={item} />,
        run: () => openChat(item.key),
      })),
    ),
    elsewhere: [
      ...issues.map((issue): PickerItem => ({
        ...issueEntry(issue),
        group: 'Jira',
        mark: <span fg={providerColors.jira}>{icons.jira}</span>,
        run: () => open('work', issue.key),
      })),
      ...pulls.map((pull): PickerItem => ({
        ...pullEntry(pull),
        group: 'GitHub',
        mark: <span fg={hex.purple}>{icons.pullRequest}</span>,
        run: () => browse(pullPage(pull.url)),
      })),
    ],
  };
};
