import { MentionAgentDefinitionsSchema } from '@visor/shared/composer/mentions';

import { conversationPath } from '../backend/actions';
import { useRead } from '../backend/useRead';

export const useAgentDefinitions = (chat: string, wanted: boolean) =>
  useRead({
    name: 'mentions',
    path: `${conversationPath(chat)}/agent-definitions`,
    schema: MentionAgentDefinitionsSchema,
    wanted,
  }) ?? [];
