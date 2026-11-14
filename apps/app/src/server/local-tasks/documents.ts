import { defineDoc } from '@earendil-works/pi-durable';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';
import {
  type EditLocalTaskInput,
  EditLocalTaskSchema,
  type LocalTask,
  type LocalTaskInput,
  LocalTaskInputSchema,
  LocalTaskRevisionSchema,
} from '@visor/shared/tasks/local-tasks';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';

export type StoredLocalTask = LocalTask & { owner: OwnerPrincipal };

export const LocalTasksDoc = defineDoc<{ tasks: Record<string, StoredLocalTask> }>({
  kind: 'durable.local-tasks',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ tasks: {} }),
});

export const publicLocalTask = ({ owner: _owner, ...task }: StoredLocalTask): LocalTask => task;

const TASK_ERROR =
  'Provide a title (1–300 characters), body (up to 30000 characters), up to six images, an optional repository path, and backlog or ready planning state.';

// No images is the same as none sent.
const normalized = ({ title, body, images, repository, planning }: LocalTaskInput) => ({
  title,
  body,
  ...(images?.length ? { images } : {}),
  ...(repository === undefined ? {} : { repository }),
  planning,
});

export const parseLocalTask = (input: unknown) =>
  normalized(parseRequest(LocalTaskInputSchema, input, TASK_ERROR));

export const parseLocalTaskEdit = (input: unknown): EditLocalTaskInput => {
  const { revision, ...task } = parseRequest(EditLocalTaskSchema, input, TASK_ERROR);

  return { ...normalized(task), revision };
};

export const parseLocalRevision = (input: unknown) =>
  parseRequest(LocalTaskRevisionSchema, input, 'Provide the current task revision.');

export const requireLocalRevision = (task: StoredLocalTask | undefined, revision: number) => {
  if (!task) throw new WorkflowControlError('invalid-request', 'Local task not found.');

  if (task.revision !== revision)
    throw new WorkflowControlError('stale', 'The task changed. Refresh before trying again.');

  return task;
};
