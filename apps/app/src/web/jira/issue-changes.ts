import { useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { JiraPersonSchema, JiraStatusCategorySchema } from '@visor/shared/jira/jira-panel';
import type {
  JiraIssue,
  JiraIssueDetail,
  JiraPerson,
  JiraTransition,
} from '@visor/shared/jira/jira-panel';
import { call } from '@visor/ui/api';
import * as z from 'zod/mini';

import { NEEDS_KEY } from '~/web/data/query-keys';
import {
  confirmInto,
  useOptimisticChanges,
  usePendingChanges,
} from '~/web/shared/useOptimisticChanges';

import {
  BOARD_ISSUES_KEY,
  ISSUE_KEY,
  issueOptions,
  issues,
  SEARCH_KEY,
  transitionsOptions,
} from './queries';

const StatusChangeSchema = z.object({
  key: z.string(),
  id: z.optional(z.string()),
  from: z.string(),
  status: z.string(),
  statusCategory: z.optional(JiraStatusCategorySchema),
});

export type StatusChange = z.infer<typeof StatusChangeSchema>;

export const AssigneeChangeSchema = z.object({
  key: z.string(),
  assignee: z.nullable(JiraPersonSchema),
  mine: z.boolean(),
});

export type AssigneeChange = z.infer<typeof AssigneeChangeSchema>;

const STATUS_CHANGES = ['jira', 'status'];
const ASSIGNEE_CHANGES = ['jira', 'assignee'];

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
    confirmInto<JiraIssue[]>(client, SEARCH_KEY, each),
  ]);
};

export const rereadIssue = (client: QueryClient, key: string) =>
  Promise.all([
    client.invalidateQueries({ queryKey: BOARD_ISSUES_KEY }),
    client.invalidateQueries({ queryKey: issueOptions(key).queryKey }),
    client.invalidateQueries({ queryKey: NEEDS_KEY }),
  ]);

export const statusChange = (
  issue: Pick<JiraIssue, 'key' | 'status'>,
  status: string,
  transition?: Pick<JiraTransition, 'id' | 'statusCategory'>,
): StatusChange => ({
  key: issue.key,
  from: issue.status,
  status,
  ...(transition ? { id: transition.id } : {}),
  ...(transition?.statusCategory ? { statusCategory: transition.statusCategory } : {}),
});

// oxlint-disable-next-line visor/comments -- Jira lists transitions from the current status
/**
 * Moves issues between statuses, from the board or an issue's page alike. Jira lists the moves from
 * where an issue is, so a move queued behind another finds its transition from where that one led.
 */
export const useStatusMoves = () => {
  const client = useQueryClient();

  return useOptimisticChanges({
    mutationKey: STATUS_CHANGES,
    schema: StatusChangeSchema,
    send: async ({ key, id, from, status }: StatusChange) => {
      const now = client.getQueryData(issueOptions(key).queryKey)?.status ?? from;

      const transition =
        id && now === from
          ? id
          : (await client.query(transitionsOptions(key, now))).find(
              (item) => item.status === status,
            )?.id;

      if (!transition) throw new Error(`Jira has no move from ${now} to ${status}.`);

      return call(issues[':key'].transitions.$post({ param: { key }, json: { id: transition } }));
    },
    confirm: (queries, change) => confirmIssueChange(queries, change, applyStatus),
    failed: ({ key, status }) => `move ${key} to ${status}`,
    retry: true,
    refresh: (queries) =>
      Promise.all(
        [BOARD_ISSUES_KEY, ISSUE_KEY, NEEDS_KEY].map((queryKey) =>
          queries.invalidateQueries({ queryKey }),
        ),
      ),
  });
};

export const usePendingIssueChanges = () => {
  const statuses = usePendingChanges(STATUS_CHANGES, StatusChangeSchema);
  const assignees = usePendingChanges(ASSIGNEE_CHANGES, AssigneeChangeSchema);

  return <Issue extends JiraIssue>(issues: Issue[]) =>
    issues.map((issue) => applyTo(applyTo(issue, statuses, applyStatus), assignees, applyAssignee));
};
