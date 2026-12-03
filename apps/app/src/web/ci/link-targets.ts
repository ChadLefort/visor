import { PULL_REQUEST_PREFIX } from '@visor/shared/github/github';
import { JIRA_BROWSE_PATH } from '@visor/shared/jira/jira-panel';

export const jiraKeyOf = (url: string) => JIRA_BROWSE_PATH.exec(url)?.[1];

export const pullOf = (url: string) => {
  const [, owner, repo, number] = PULL_REQUEST_PREFIX.exec(url) ?? [];

  return owner && repo && number ? { owner, repo, number } : undefined;
};
