import * as z from 'zod/mini';

import { ImageAttachmentsSchema } from '../images/attachments';
import { JIRA_KEY } from '../jira-panel';
import type { WorkspaceRuntime } from '../types';

export const LOCAL_TASK_ID =
  /^task-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const CHAT_ID = /^chat-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A new chat's key, which `CHAT_ID` matches. */
export const newChatKey = () => `chat-${crypto.randomUUID()}`;

/** A key people recognize, like PROJ-123, unlike a local task's or chat's generated id. */
export const isTicketKey = (key: string) => JIRA_KEY.test(key);

export const isTaskKey = (key: string) =>
  isTicketKey(key) || LOCAL_TASK_ID.test(key) || CHAT_ID.test(key);

const RevisionSchema = z.int().check(z.gte(0));

const TASK_FIELDS = {
  title: z.string().check(z.maxLength(300), z.trim(), z.minLength(1)),
  body: z.string().check(z.maxLength(30000)),
  /** Images the description refers to as [Image #1], [Image #2] and so on. */
  images: z.optional(ImageAttachmentsSchema),
  /** The repository a coding task works in; without one the task is a plain conversation. */
  repository: z.optional(z.string().check(z.startsWith('/'), z.maxLength(4096))),
};

export type StartLocalTaskInput = { revision: number; workspaceRuntime?: WorkspaceRuntime };

/** Deleting a task names the revision it was made from. */
export const LocalTaskRevisionSchema = z.strictObject({ revision: RevisionSchema });

export type DeleteLocalTaskInput = z.infer<typeof LocalTaskRevisionSchema>;

export const LocalTaskSchema = z
  .object({
    ...TASK_FIELDS,
    id: z.string().check(z.regex(LOCAL_TASK_ID)),
    revision: RevisionSchema,
    createdAt: z.string(),
    updatedAt: z.string(),
    ticketKey: z.optional(z.string()),
  })
  .check(z.refine((task) => task.ticketKey === undefined || task.ticketKey === task.id));

export type LocalTask = z.infer<typeof LocalTaskSchema>;

/** What a new task is made of: what Start in a project gives it. */
export type LocalTaskInput = Pick<LocalTask, 'title' | 'body' | 'images' | 'repository'>;
