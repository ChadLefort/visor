import type { ExtensionPickSchema } from '@visor/shared/browser/browser-extension';
import type { Ticket } from '@visor/shared/chats/ticket';
import type * as z from 'zod/mini';

export const extensionTicket: Ticket = {
  key: 'chat-extension',
  source: 'local',
  kind: 'chat',
  summary: 'Extension draft fixture',
  description: '',
  conversationId: 'fixture-internal-id',
  mode: 'manual',
  status: 'waiting',
  stage: 'research',
  stages: [],
  createdAt: '',
  updatedAt: '',
  results: [],
};

export const extensionPick = (name = 'imported'): z.infer<typeof ExtensionPickSchema> => ({
  kind: 'view',
  url: `https://${name}.example/`,
  title: name,
  image:
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPrsAAAAASUVORK5CYII=',
  size: { width: 1, height: 1 },
});
