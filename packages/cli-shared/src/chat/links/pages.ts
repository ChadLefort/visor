import { parsePullPrefix } from '@visor/shared/github/github';
import { jiraKeyOf } from '@visor/shared/jira/jira-panel';
import { needHref } from '@visor/shared/needs-you/needs-you';

export const ticketPage = (key: string) => needHref({ kind: 'jira', key });

export const jiraPage = (url: string) => {
  const key = jiraKeyOf(url);

  return key ? ticketPage(key) : url;
};

export const pullOf = (url: string) => {
  const pull = parsePullPrefix(url);

  return pull && { repository: `${pull.owner}/${pull.repo}`, number: Number(pull.number) };
};

export const pullPage = (url: string) => {
  const pull = pullOf(url);

  return pull ? needHref({ kind: 'pull', ...pull }) : url;
};
