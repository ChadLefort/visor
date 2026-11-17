import { JIRA_KEY, ticketProjectKey } from '@visor/shared/jira-panel';

// A key standing on its own in text: not part of a longer word or key, like `XAP-12` or `AP-12-3`.
const KEYS = new RegExp(`(?<![\\w-])${JIRA_KEY.source.slice(1, -1)}(?![\\w-])`, 'g');

/**
 * The first Jira ticket key in what someone typed, like `TEST-5394` in "Fix TEST-5394's redirect", for
 * capture to link. With `projects`, only a key in one of those Jira projects counts, so words like
 * "UTF-8" aren't taken for a ticket. The text itself is left as it was.
 */
export const typedTicketKey = (text: string, projects?: readonly string[]) =>
  text.match(KEYS)?.find((key) => !projects || projects.includes(ticketProjectKey(key)));
