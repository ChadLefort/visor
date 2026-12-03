import { JIRA_KEY, ticketProjectKey } from '@visor/shared/jira/jira-panel';

// A key standing on its own in text, or starting a branch name like `TEST-12-fix-login`, as
// `JIRA_KEY_PREFIX` reads one; not part of a longer word or number, like `XAP-12` or `TEST-12-3`.
const KEYS = new RegExp(`(?<![\\w-])${JIRA_KEY.source.slice(1, -1)}(?!\\w|-\\d)`, 'g');

/**
 * The first Jira ticket key in what someone typed, like `TEST-5394` in "Fix TEST-5394's redirect", for
 * capture to link. Only a key in one of `projects`, the Jira project keys Visor knows, counts, so
 * words like "UTF-8" or "ISO-8601" aren't taken for tickets; with none, nothing is. The text itself
 * is left as it was.
 */
export const typedTicketKey = (text: string, projects: readonly string[]) =>
  text.match(KEYS)?.find((key) => projects.includes(ticketProjectKey(key)));
