/** The tabs that count open pull requests. */
export const COUNTED_TABS = ['mine', 'review', 'all'] as const;

/** The tabs that show a list, whose shape this device remembers. */
export const LIST_TABS = [...COUNTED_TABS, 'actions'] as const;

/** The GitHub page's tabs, in the order they show. */
export const GITHUB_TABS = [...LIST_TABS, 'deploy'] as const;

/** Every tab but Your PRs, which is the page with no tab in its address. */
export const [, ...ADDRESSED_TABS] = GITHUB_TABS;

export type GithubTab = (typeof GITHUB_TABS)[number];
