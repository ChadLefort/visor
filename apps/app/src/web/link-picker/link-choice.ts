import type { GithubPull } from '@visor/shared/github';
import type { JiraIssue } from '@visor/shared/jira-panel';
import type { PlanningEvent, PlanningTodo } from '@visor/shared/planning';

/**
 * What the link picker links: a Jira ticket, a pull request, a todo, an event, a chat, one of this
 * instance's projects by its folder, or a web link.
 */
export type LinkChoice =
  | { kind: 'ticket'; key: string; summary?: string }
  | { kind: 'pull'; url: string; number: number }
  | { kind: 'todo'; item: PlanningTodo }
  | { kind: 'event'; item: PlanningEvent }
  | { kind: 'chat'; key: string; summary: string }
  | { kind: 'project'; path: string; name: string }
  | { kind: 'url'; url: string };

export type LinkKind = LinkChoice['kind'];

/** How many of a kind the picker suggests, before typing and from a search alike. */
export const SUGGESTED = 8;

export type TicketResult = Pick<JiraIssue, 'key' | 'summary'> &
  Partial<Pick<JiraIssue, 'status' | 'statusCategory'>>;

export type PullResult = Pick<GithubPull, 'url' | 'number' | 'repository' | 'title'> &
  Partial<Pick<GithubPull, 'state' | 'draft' | 'review' | 'mergeable' | 'checks'>>;
