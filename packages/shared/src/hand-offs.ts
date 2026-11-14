import * as z from 'zod/mini';

import { LinkedChatSchema } from './link';
import { MAX_MESSAGE_LENGTH } from './messages';
import { ModelChoiceSchema } from './types';

const UrlSchema = z.string().check(z.maxLength(300));

/**
 * A message that mentions linked instances goes to each as a chat there, started by Visor as the
 * message is sent, on the model the message mentions or the instance's own default. One that
 * mentions a chat this conversation started on an instance carries on in that chat instead.
 */
export const HandOffInputSchema = z
  .object({
    /** The instances, by address. */
    instances: z.array(UrlSchema).check(z.maxLength(5)),
    /** The chats to carry on, by the instance they're on and their key there. */
    chats: z.optional(
      z
        .array(z.object({ url: UrlSchema, key: z.string().check(z.maxLength(200)) }))
        .check(z.maxLength(5)),
    ),
    model: z.optional(ModelChoiceSchema),
    /** What the chats start with: the message without mentions their agents would act on again. */
    prompt: z.string().check(z.minLength(1), z.maxLength(MAX_MESSAGE_LENGTH)),
  })
  .check(
    z.refine((input) => input.instances.length + (input.chats?.length ?? 0) > 0, {
      error: 'Mention an instance or a chat on one.',
    }),
  );

export type HandOffInput = z.infer<typeof HandOffInputSchema>;

/** One instance a message was handed to, and how starting the chat there went. */
export const HandOffSchema = z.object({
  id: z.string(),
  instance: z.object({ url: z.string(), name: z.string() }),
  model: z.optional(ModelChoiceSchema),
  status: z.enum(['started', 'failed']),
  chat: z.optional(LinkedChatSchema),
  /** It carried on a chat there rather than starting one. */
  continued: z.optional(z.literal(true)),
  error: z.optional(z.string()),
});

export type HandOff = z.infer<typeof HandOffSchema>;

/** Tries a hand-off that failed again, on its model or on the instance's default. */
export const HandOffRetrySchema = z.object({
  id: z.string().check(z.minLength(1), z.maxLength(200)),
  withoutModel: z.optional(z.literal(true)),
});
