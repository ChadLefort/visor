import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { ModelCatalogSchema } from '@visor/shared/chats/conversation';

export const AVAILABLE_MODELS = '/api/models/available';

export const useModelCatalog = (path: string, enabled = true) => {
  const { chats } = useApp();

  return useQuery({
    queryKey: ['chat', 'models', path],
    queryFn: ({ signal }) => chats.get(path, ModelCatalogSchema, signal),
    staleTime: 60_000,
    enabled,
  });
};
