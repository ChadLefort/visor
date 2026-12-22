import { apiPath } from '@visor/shared/api/api-paths';
import { MentionAgentDefinitionsSchema } from '@visor/shared/composer/mentions';

import { useRead } from '../backend/useRead';

export const useAgentDefinitions = (chat: string, wanted: boolean) =>
  useRead({
    path: apiPath('chatAgentDefinitions', { key: chat }),
    schema: MentionAgentDefinitionsSchema,
    wanted,
  }) ?? [];
