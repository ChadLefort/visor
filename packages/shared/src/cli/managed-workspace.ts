import { JIRA_KEY, JIRA_KEY_PREFIX } from '../jira/jira-panel';

export const ticketHost = (
  item: { key: string; linkedTicket?: { key: string } } | undefined | null,
) => {
  const key = item && JIRA_KEY.test(item.key) ? item.key : item?.linkedTicket?.key;

  return key && JIRA_KEY.test(key) ? key.toLowerCase() : undefined;
};

export const branchHost = (branch: string) =>
  JIRA_KEY_PREFIX.exec(branch)?.[0].toLowerCase() ??
  (branch
    .toLowerCase()
    .replaceAll(/[^a-z0-9-]+/g, '-')
    .slice(0, 63)
    .replaceAll(/^-+|-+$/g, '') ||
    'workspace');
