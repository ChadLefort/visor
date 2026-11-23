import {
  EXTENSION_LIMITS,
  ExtensionConversationSchema,
  ExtensionOriginSchema,
} from '@visor/shared/browser-extension';
import * as z from 'zod/mini';

/** Errors and names the popup shows, cut to a title's length. */
export const MessageSchema = z.string().check(z.maxLength(EXTENSION_LIMITS.title));

/** A conversation's title as the popup and badge show it. */
export const conversationTitle = (title: string | undefined) => title || 'Untitled conversation';

export const TabIdSchema = z.number().check(z.int(), z.minimum(0));

export const BindingSchema = z.strictObject({
  tabId: TabIdSchema,
  sourceOrigin: z.string().check(z.url()),
  pairingId: z.uuid(),
  receiverId: z.uuid(),
  origin: ExtensionOriginSchema,
  key: ExtensionConversationSchema.shape.key,
  title: ExtensionConversationSchema.shape.title,
});

export type Binding = z.infer<typeof BindingSchema>;

export const ControlStateSchema = z.strictObject({
  enabled: z.boolean(),
  status: z.enum(['off', 'connecting', 'ready', 'working']),
  error: z.nullable(MessageSchema),
});

export type ControlState = z.infer<typeof ControlStateSchema>;

export const PairingSchema = z.strictObject({
  id: z.uuid(),
  origin: ExtensionOriginSchema,
  name: MessageSchema,
});

/** The connection code the popup is typing, and why the worker's last try with it failed. */
export const PairingDraftSchema = z.strictObject({
  code: z.string().check(z.maxLength(8192)),
  error: z.nullable(MessageSchema),
});

export type PairingDraft = z.infer<typeof PairingDraftSchema>;
