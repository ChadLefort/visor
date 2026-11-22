/**
 * How long a search box waits after the last key before it searches, and the fewest letters it
 * searches for. Each search can cost a Jira request or a gh process, so the palette and the link
 * pickers wait alike.
 */
export const SEARCH_WAIT = 300;

export const SEARCH_MIN = 2;
