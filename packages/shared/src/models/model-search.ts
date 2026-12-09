import { modelReference } from './model-options';
import type { ModelOption } from './model-options';

type SearchModel = Pick<ModelOption, 'id' | 'name' | 'provider'>;

type MatchMode = 'literal' | 'words' | 'handle';

const handle = (text: string) => text.toLowerCase().replaceAll(/[^\p{L}\p{N}]+/gu, '');

/** Slash commands keep literal names; the picker takes words and mentions take handles. */
export const modelMatches = (model: SearchModel, query: string, mode: MatchMode) => {
  const fields = [model.name, model.id];

  if (mode !== 'literal') {
    fields.push(mode === 'handle' ? modelReference(model.provider, model.id) : model.provider);
  }

  const normalize = mode === 'handle' ? handle : (text: string) => text.toLowerCase();
  const normalized = fields.map(normalize);
  const text = normalized.join(' ');
  const wanted = normalize(query.trim());
  const terms = mode === 'words' ? wanted.split(/\s+/).filter(Boolean) : [wanted];

  return mode === 'literal'
    ? normalized.some((field) => field.includes(wanted))
    : terms.every((term) => text.includes(term));
};

export const findModel = <Model extends SearchModel>(models: readonly Model[], typed: string) => {
  const query = typed.trim().toLowerCase();

  if (!query) return undefined;

  return (
    models.find(
      (model) => model.id.toLowerCase() === query || model.name.toLowerCase() === query,
    ) ?? models.find((model) => modelMatches(model, query, 'literal'))
  );
};
