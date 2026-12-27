import { JIRA_KEY, ticketProjectKey } from '@visor/shared/jira/jira-panel';

const KEYS = new RegExp(`(?<![\\w-])${JIRA_KEY.source.slice(1, -1)}(?!\\w|-\\d)`, 'g');

export const typedTicketKey = (text: string, projects: readonly string[]) =>
  text.match(KEYS)?.find((key) => projects.includes(ticketProjectKey(key)));
