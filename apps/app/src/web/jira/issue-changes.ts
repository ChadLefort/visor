import type { QueryClient } from '@tanstack/react-query';
import {
  type JiraIssue,
  type JiraIssueDetail,
  type JiraPerson,
  JiraPersonSchema,
  JiraStatusCategorySchema,
} from '@visor/shared/jira-panel';
import * as z from 'zod/mini';

import { NEEDS_KEY } from '@/web/data/query-keys';
import { confirmInto, usePendingChanges } from '@/web/shared/useOptimisticChanges';

import { BOARD_ISSUES_KEY, issueOptions } from './queries';

/** A move picked from the status menu: the transition, the status it was read from and where it leads. */
export const StatusChangeSchema = z.object({
  key: z.string(),
  id: z.string(),
  from: z.string(),
  status: z.string(),
  statusCategory: z.optional(JiraStatusCategorySchema),
});

export type StatusChange = z.infer<typeof StatusChangeSchema>;

/** Who the issue goes to, whole so their name shows before Jira answers, or nobody. */
export const AssigneeChangeSchema = z.object({
  key: z.string(),
  assignee: z.nullable(JiraPersonSchema),
  mine: z.boolean(),
});

export type AssigneeChange = z.infer<typeof AssigneeChangeSchema>;

const STATUS_CHANGES = ['jira', 'status'];
const ASSIGNEE_CHANGES = ['jira', 'assignee'];

/** Each issue's status moves wait on each other, and on nothing else. */
export const statusChanges = (key: string) => [...STATUS_CHANGES, key];

export const assigneeChanges = (key: string) => [...ASSIGNEE_CHANGES, key];

type StatusFields = Pick<JiraIssue, 'status' | 'statusId' | 'statusCategory'>;

// Until Jira answers, the issue goes by its new status's name, as a card dragged on the board does.
export const applyStatus = <Issue extends StatusFields>(
  issue: Issue,
  { status, statusCategory }: StatusChange,
): Issue => {
  const next = { ...issue, status };

  delete next.statusId;
  delete next.statusCategory;

  return statusCategory ? { ...next, statusCategory } : next;
};

type AssigneeFields = { assignee?: JiraPerson; mine?: boolean };

export const applyAssignee = <Issue extends AssigneeFields>(
  issue: Issue,
  { assignee, mine }: AssigneeChange,
): Issue => {
  const next = { ...issue, mine };

  delete next.assignee;

  return assignee ? { ...next, assignee } : next;
};

const applyTo = <Change extends { key: string }, Issue extends { key: string }>(
  issue: Issue,
  changes: Change[],
  apply: (issue: Issue, change: Change) => Issue,
) => changes.filter(({ key }) => key === issue.key).reduce(apply, issue);

/** Writes a change Jira has into the issue and every board and search that lists it. */
export const confirmIssueChange = async <Change extends { key: string }>(
  client: QueryClient,
  change: Change,
  apply: <Issue extends StatusFields & AssigneeFields>(issue: Issue, change: Change) => Issue,
) => {
  const each = (issues: JiraIssue[]) =>
    issues.map((issue) => (issue.key === change.key ? apply(issue, change) : issue));

  await Promise.all([
    confirmInto<JiraIssueDetail>(client, issueOptions(change.key).queryKey, (issue) =>
      apply(issue, change),
    ),
    confirmInto<JiraIssue[]>(client, BOARD_ISSUES_KEY, each),
    confirmInto<JiraIssue[]>(client, ['jira', 'search'], each),
  ]);
};

/** The issue, the boards and Needs you, once the last change of a kind has landed. */
export const rereadIssue = (client: QueryClient, key: string) =>
  Promise.all([
    client.invalidateQueries({ queryKey: BOARD_ISSUES_KEY }),
    client.invalidateQueries({ queryKey: issueOptions(key).queryKey }),
    client.invalidateQueries({ queryKey: NEEDS_KEY }),
  ]);

/** Lays the status moves and assignees still on their way to Jira over a list of its issues. */
export const usePendingIssueChanges = () => {
  const statuses = usePendingChanges(STATUS_CHANGES, StatusChangeSchema);
  const assignees = usePendingChanges(ASSIGNEE_CHANGES, AssigneeChangeSchema);

  return <Issue extends JiraIssue>(issues: Issue[]) =>
    issues.map((issue) => applyTo(applyTo(issue, statuses, applyStatus), assignees, applyAssignee));
};
