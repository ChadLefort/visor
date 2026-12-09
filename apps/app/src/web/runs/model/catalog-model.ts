import { modelReference } from '@visor/shared/models/model-options';

import { useAvailableModelCatalog } from './queries';

export const useCatalogModel = (chosen?: { provider: string; modelId: string }) => {
  const catalog = useAvailableModelCatalog();
  const listed = [...(catalog.data?.models ?? []), ...(catalog.data?.hidden ?? [])];

  const registered =
    chosen &&
    listed.find((model) => model.provider === chosen.provider && model.id === chosen.modelId);

  const selected =
    registered ??
    (chosen && {
      provider: chosen.provider,
      id: chosen.modelId,
      name: modelReference(chosen.provider, chosen.modelId),
    });

  return { catalog, registered, selected };
};
