import type { GithubPull } from '@visor/shared/github/github';
import type { JiraIssue } from '@visor/shared/jira/jira-panel';
import type { PlanningEvent, PlanningTodo } from '@visor/shared/todos/planning';

export type LinkChoice =
  | { kind: 'ticket'; key: string; summary?: string }
  | { kind: 'pull'; url: string; number: number }
  | { kind: 'todo'; item: PlanningTodo }
  | { kind: 'event'; item: PlanningEvent }
  | { kind: 'chat'; key: string; summary: string }
  | { kind: 'project'; path: string; name: string }
  | { kind: 'url'; url: string };

export type LinkKind = LinkChoice['kind'];

export type TicketResult = Pick<JiraIssue, 'key' | 'summary'> &
  Partial<Pick<JiraIssue, 'status' | 'statusCategory'>>;

export type PullResult = Pick<GithubPull, 'url' | 'number' | 'repository' | 'title'> &
  Partial<Pick<GithubPull, 'state' | 'draft' | 'review' | 'mergeable' | 'checks'>>;
