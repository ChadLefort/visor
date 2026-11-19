import { modelMatches } from '@visor/shared/models/model-search';
import { type ModelOption, modelReference } from '@visor/shared/types';

export const favoriteKey = (model: Pick<ModelOption, 'provider' | 'id'>) =>
  modelReference(model.provider, model.id);

export const filterModels = (
  models: ModelOption[],
  favorites: string[],
  query: string,
  filters: { favoritesOnly?: boolean; provider?: string } = {},
) => {
  const preferred = new Set(favorites);

  return models
    .filter((model) => {
      if (filters.favoritesOnly && !preferred.has(favoriteKey(model))) return false;

      if (filters.provider && model.provider !== filters.provider) return false;

      return modelMatches(model, query, 'words');
    })
    .sort(
      (first, second) =>
        Number(preferred.has(favoriteKey(second))) - Number(preferred.has(favoriteKey(first))) ||
        first.provider.localeCompare(second.provider) ||
        first.name.localeCompare(second.name) ||
        first.id.localeCompare(second.id),
    );
};

export type ModelSection = { id: string; title: string; models: ModelOption[] };

// Favorites first, then one section per provider. Each model appears once.
export const modelSections = (models: ModelOption[], favorites: string[]): ModelSection[] => {
  const preferred = new Set(favorites);
  const sections: ModelSection[] = [];
  const pinned = models.filter((model) => preferred.has(favoriteKey(model)));

  if (pinned.length) sections.push({ id: 'favorites', title: 'Favorites', models: pinned });

  for (const model of models) {
    if (preferred.has(favoriteKey(model))) continue;

    const section = sections.find((item) => item.id === `provider:${model.provider}`);

    if (section) section.models.push(model);
    else
      sections.push({ id: `provider:${model.provider}`, title: model.provider, models: [model] });
  }

  return sections;
};

export const contextWindowLabel = (tokens: number | null) => {
  if (!tokens) return undefined;

  if (tokens >= 1_000_000) return `${Number((tokens / 1_000_000).toFixed(1))}M`;

  return `${Math.round(tokens / 1000)}K`;
};

export const supportsReasoning = (model: ModelOption) =>
  model.thinkingLevels.some((level) => level !== 'off');
