import * as z from 'zod/mini';

import { LinkedChatSchema } from '../link/link';
import { ModelChoiceSchema } from '../models/model-options';
import { MAX_MESSAGE_LENGTH } from './messages';

const UrlSchema = z.string().check(z.maxLength(16_384));

export const HandOffInputSchema = z
  .object({
    instances: z.array(UrlSchema).check(z.maxLength(5)),
    chats: z.optional(
      z
        .array(z.object({ url: UrlSchema, key: z.string().check(z.maxLength(200)) }))
        .check(z.maxLength(5)),
    ),
    model: z.optional(ModelChoiceSchema),
    prompt: z.string().check(z.minLength(1), z.maxLength(MAX_MESSAGE_LENGTH)),
  })
  .check(
    z.refine((input) => input.instances.length + (input.chats?.length ?? 0) > 0, {
      error: 'Mention an instance or a chat on one.',
    }),
  );

export type HandOffInput = z.infer<typeof HandOffInputSchema>;

export const HandOffSchema = z.object({
  id: z.string(),
  instance: z.object({ url: z.string(), name: z.string() }),
  model: z.optional(ModelChoiceSchema),
  status: z.enum(['started', 'failed']),
  chat: z.optional(LinkedChatSchema),
  continued: z.optional(z.literal(true)),
  error: z.optional(z.string()),
});

export type HandOff = z.infer<typeof HandOffSchema>;

export const startedOn = (continued?: boolean) => (continued ? 'Continued on' : 'Started on');

export const HAND_OFF_FAILED = {
  start: "Couldn't start on",
  carryOn: 'Couldn\'t carry on "{chat}" on',
} as const;

export const couldNotStartOn = ({ continued, chat }: Pick<HandOff, 'continued' | 'chat'>) =>
  continued
    ? HAND_OFF_FAILED.carryOn.replace('{chat}', () => chat?.summary ?? '')
    : HAND_OFF_FAILED.start;

export const HandOffRetrySchema = z.object({
  id: z.string().check(z.minLength(1), z.maxLength(200)),
  withoutModel: z.optional(z.literal(true)),
});
