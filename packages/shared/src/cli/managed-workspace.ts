import { JIRA_KEY } from '../jira/jira-panel';

export const workspaceHost = (
  item: { key: string; linkedTicket?: { key: string } } | undefined | null,
  branch: string,
) => {
  const key = item && JIRA_KEY.test(item.key) ? item.key : item?.linkedTicket?.key;

  if (key && JIRA_KEY.test(key)) return key.toLowerCase();

  return (
    branch
      .toLowerCase()
      .replaceAll(/[^a-z0-9-]+/g, '-')
      .slice(0, 63)
      .replaceAll(/^-+|-+$/g, '') || 'workspace'
  );
};
