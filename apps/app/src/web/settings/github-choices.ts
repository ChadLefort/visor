import type { Key } from 'react-aria-components';

export const GITHUB_CHOICES = [
  ['all', 'All'],
  ['mine', 'Only mine'],
  ['organizations', "Only my organizations'"],
] as const;

export const githubRepositories = (choice: Key | null) =>
  choice === 'mine' || choice === 'organizations' ? choice : undefined;
