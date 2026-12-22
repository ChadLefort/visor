import { ticketPath } from '@visor/shared/chats/ticket-path';
import { MentionAgentDefinitionsSchema } from '@visor/shared/composer/mentions';

import { useRead } from '../backend/useRead';

export const useAgentDefinitions = (chat: string, wanted: boolean) =>
  useRead({
    path: `${ticketPath(chat)}/agent-definitions`,
    schema: MentionAgentDefinitionsSchema,
    wanted,
  }) ?? [];
