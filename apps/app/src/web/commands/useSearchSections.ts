import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { Instance } from '@visor/shared/link/instances';
import { SEARCH_MIN, SEARCH_WAIT } from '@visor/shared/search';
import { GithubIcon, JiraIcon } from '@visor/ui/marks/BrandIcons';
import type { IconComponent } from '@visor/ui/marks/BrandIcons';

import { searchPullsOptions } from '~/web/github/queries';
import { pullRoute } from '~/web/github/route-params';
import { searchOptions as jiraSearchOptions } from '~/web/jira/queries';

export type PaletteCategory =
  'all' | 'chats' | 'tickets' | 'projects' | 'jira' | 'github' | 'actions';

export type Entry = {
  id: string;
  label: string;
  detail?: string;
  icon: IconComponent;
  instance?: Instance;
  shortcut?: string;
  /** Found by a Jira or GitHub search, which may match text the row doesn't show. */
  found?: boolean;
  run: () => void;
};

export type Section = { id: string; title: string; category: PaletteCategory; entries: Entry[] };

type SearchServices = { jira: boolean; github: boolean };

const useRemoteSearch = (
  category: PaletteCategory,
  query: string,
  { jira, github }: SearchServices,
) => {
  const [term] = useDebouncedValue(query.trim(), {
    // Only the devtools read a key, and each keyed instance keeps a listener for them.
    key: import.meta.env.DEV ? 'palette-search' : undefined,
    wait: SEARCH_WAIT,
  });

  const searched = term.length >= SEARCH_MIN ? term : '';
  const shows = (view: PaletteCategory) => category === 'all' || category === view;

  const issues = useQuery({
    ...jiraSearchOptions(searched),
    enabled: Boolean(searched) && jira && shows('jira'),
    placeholderData: keepPreviousData,
  });

  const pulls = useQuery({
    ...searchPullsOptions(searched),
    enabled: Boolean(searched) && github && shows('github'),
  });

  return {
    issues: issues.data ?? [],
    pulls: pulls.data ?? [],
    searched,
    searching:
      term !== query.trim() || (Boolean(searched) && (issues.isFetching || pulls.isFetching)),
    short: query.trim().length < SEARCH_MIN,
  };
};

export const useSearchSections = (
  category: PaletteCategory,
  query: string,
  services: SearchServices,
) => {
  const navigate = useNavigate();
  const { issues, pulls, searched, searching, short } = useRemoteSearch(category, query, services);

  const sections: Section[] = [
    {
      id: 'jira',
      title: 'Jira',
      category: 'jira',
      entries: (searched && services.jira ? issues : []).map((issue) => ({
        id: `jira:${issue.key}`,
        label: issue.summary,
        detail: issue.key,
        icon: JiraIcon,
        found: true,
        run: () => void navigate({ to: '/jira/$key', params: { key: issue.key } }),
      })),
    },
    {
      id: 'github',
      title: 'GitHub',
      category: 'github',
      entries: (searched && services.github ? pulls : []).map((pull) => {
        const params = pullRoute(pull.repository, pull.number);

        return {
          id: `github:${pull.repository}#${pull.number}`,
          label: pull.title,
          detail: `${params.repo}#${pull.number}`,
          icon: GithubIcon,
          found: true,
          run: () =>
            void navigate({
              to: '/github/$owner/$repo/pull/$number',
              params,
            }),
        };
      }),
    },
  ];

  return { sections, searching, short };
};
