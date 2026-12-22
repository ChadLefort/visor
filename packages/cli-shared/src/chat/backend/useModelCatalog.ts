import { ModelCatalogSchema } from '@visor/shared/chats/conversation';

import { useReadQuery } from './useRead';

export const useModelCatalog = (path: string, wanted = true) =>
  useReadQuery({ path, schema: ModelCatalogSchema, wanted });
