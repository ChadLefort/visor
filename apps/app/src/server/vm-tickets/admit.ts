import { PULL_REQUEST_URL } from '@visor/shared/github/github';
import { ImageAttachmentsSchema } from '@visor/shared/images/attachments';
import { AgentSettingsSchema } from '@visor/shared/models/model-options';
import { CHAT_ID, isTicketKey } from '@visor/shared/tasks/local-tasks';
import { WorkflowModeSchema } from '@visor/shared/workflow/workflow-policy';
import * as z from 'zod/mini';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { projectDirectories } from '~/server/chats/projects';
import { requireProject } from '~/server/repositories/repositories';
import type { FeatureContext } from '~/server/runtime/feature-context';
import type { Engine } from '~/server/workflow/engine';
import { AGENT_REPORT_ENTRY } from '~/server/workflow/subagents/documents';

import { TaskKeySchema } from './ticket-asks';

const TicketKeySchema = TaskKeySchema.check(z.refine((key) => !CHAT_ID.test(key)));

export const NewTicketSchema = z.object({
  key: TicketKeySchema,
  project: z.string().check(z.startsWith('/'), z.maxLength(4096)),
  summary: z.string().check(z.maxLength(1000)),
  description: z.string(),
  mode: WorkflowModeSchema,
  workflow: z.optional(z.string().check(z.maxLength(100))),
  images: z.optional(ImageAttachmentsSchema),
  agent: z.optional(AgentSettingsSchema),
  byAgent: z.optional(z.literal(true)),
});

export type NewTicket = z.infer<typeof NewTicketSchema>;

export const TicketFeedbackSchema = z.object({
  key: TicketKeySchema,
  feedback: z.string().check(z.minLength(1)),
  pull: z.string().check(z.maxLength(300), z.regex(PULL_REQUEST_URL)),
  requestId: z.string().check(z.minLength(1), z.maxLength(300)),
});

export const TicketNoteSchema = z.object({
  key: TicketKeySchema,
  note: z.string().check(z.minLength(1), z.maxLength(2000)),
});

export const FeedbackTakenSchema = z.object({ taken: z.boolean() });

export const GuestTicketSchema = z.union([TicketFeedbackSchema, TicketNoteSchema, NewTicketSchema]);

type GuestTicket = z.infer<typeof GuestTicketSchema>;

export const createTicketAdmitter = ({
  harness,
  root,
  context,
  engine,
}: FeatureContext & { engine: () => Engine }) => {
  const admit = async ({ project, byAgent, ...ticket }: NewTicket, owner: OwnerPrincipal) => {
    const sourceRepo = requireProject(
      await projectDirectories(harness(), root(), context),
      project,
    );

    return engine().admit(
      {
        ...ticket,
        source: isTicketKey(ticket.key) ? 'jira' : 'local',
        kind: 'coding',
        sourceRepo,
        workspaceRuntime: 'host',
        ...(byAgent ? { guarded: true, origin: 'agent' } : {}),
      },
      owner,
    );
  };

  const note = async (key: string, text: string) => {
    const conversation = await engine().conversationFor(key);

    await conversation.submit(
      {
        type: 'write',
        requestId: `vm-note:${Bun.hash(text)}`,
        entry: {
          kind: AGENT_REPORT_ENTRY,
          data: { name: 'Your branch' },
          model: [
            {
              role: 'user',
              content: `Visor on the owner's computer says this about the ticket's branch there:\n\n${text}`,
              timestamp: Date.now(),
            },
          ],
        },
      },
      context,
    );

    return { noted: true };
  };

  return async (given: GuestTicket, owner: OwnerPrincipal) => {
    if ('note' in given) return note(given.key, given.note);

    if (!('feedback' in given)) return admit(given, owner);

    const { key, feedback, pull, requestId } = given;

    return { taken: await engine().handOff(key, feedback, pull, requestId) };
  };
};
