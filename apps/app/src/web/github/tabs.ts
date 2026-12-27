export const COUNTED_TABS = ['mine', 'review', 'all'] as const;

export const LIST_TABS = [...COUNTED_TABS, 'actions'] as const;

export const GITHUB_TABS = [...LIST_TABS, 'deploy'] as const;

export type GithubTab = (typeof GITHUB_TABS)[number];

export const ADDRESSED_TABS = GITHUB_TABS.filter(
  (tab): tab is Exclude<GithubTab, 'mine'> => tab !== 'mine',
);
