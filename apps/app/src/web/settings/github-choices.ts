import type { Key } from 'react-aria-components';

/** Whose repositories the GitHub page shows, as Settings and setup offer them. */
export const GITHUB_CHOICES = [
  ['all', 'All'],
  ['mine', 'Only mine'],
  ['organizations', "Only my organizations'"],
] as const;

// All is the setting left unset.
export const githubRepositories = (choice: Key | null) =>
  choice === 'mine' || choice === 'organizations' ? choice : undefined;
