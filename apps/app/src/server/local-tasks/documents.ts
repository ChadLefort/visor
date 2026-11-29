import { defineDoc } from '@earendil-works/pi-durable';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';
import { LocalTaskRevisionSchema } from '@visor/shared/tasks/local-tasks';
import type { LocalTask } from '@visor/shared/tasks/local-tasks';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';

export type StoredLocalTask = LocalTask & { owner: OwnerPrincipal };

export const LocalTasksDoc = defineDoc<{ tasks: Record<string, StoredLocalTask> }>({
  kind: 'durable.local-tasks',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ tasks: {} }),
});

export const publicLocalTask = ({ owner: _owner, ...task }: StoredLocalTask): LocalTask => task;

export const parseLocalRevision = (input: unknown) =>
  parseRequest(LocalTaskRevisionSchema, input, 'Provide the current task revision.');

export const requireLocalRevision = (task: StoredLocalTask | undefined, revision: number) => {
  if (!task) throw new WorkflowControlError('invalid-request', 'Local task not found.');

  if (task.revision !== revision) {
    throw new WorkflowControlError('stale', 'The task changed. Refresh before trying again.');
  }

  return task;
};
