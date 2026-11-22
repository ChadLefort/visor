/**
 * How long a search box waits after the last key before it searches, and the fewest letters it
 * searches for. Each search can cost a Jira request or a gh process, so the palette and the link
 * pickers wait alike.
 */
export const SEARCH_WAIT = 300;

export const SEARCH_MIN = 2;

/** How long a file mention waits on typing before it searches, in milliseconds. */
export const MENTION_SEARCH_WAIT = 150;

/** How many of each kind a link picker suggests, before typing and from a search alike. */
export const SUGGESTED = 8;

/** The days of events a link picker offers around today: the last month's and the next three months'. */
export const EVENTS_BEFORE = 30;

export const EVENTS_AFTER = 90;
