import {
  EXTENSION_CODE_MAX,
  EXTENSION_LIMITS,
  ExtensionConversationSchema,
  ExtensionOriginSchema,
} from '@visor/shared/browser/browser-extension';
import * as z from 'zod/mini';

export const MessageSchema = z.string().check(z.maxLength(EXTENSION_LIMITS.title));

export const shownMessage = (text: string) => text.slice(0, EXTENSION_LIMITS.title);

export const failureMessage = (error: unknown, fallback: string) =>
  shownMessage(error instanceof Error ? error.message : fallback);

export const conversationTitle = (title: string | undefined) => title || 'Untitled conversation';

export const TabIdSchema = z.number().check(z.int(), z.minimum(0));

export const BindingSchema = z.strictObject({
  tabId: TabIdSchema,
  sourceOrigin: z.string().check(z.url()),
  pairingId: z.uuid(),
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

export const PairingDraftSchema = z.strictObject({
  code: z.string().check(z.maxLength(EXTENSION_CODE_MAX)),
  error: z.nullable(MessageSchema),
});

export type PairingDraft = z.infer<typeof PairingDraftSchema>;
