import { readOwnedJson } from '@visor/shared/profile/owned-json.node';
import { JsonObjectSchema, parseOrThrow } from '@visor/shared/wire';

const UNAVAILABLE = 'Usage credential source is unavailable.';

export const readJsonFile = (path: string): Record<string, unknown> | null => {
  const data = readOwnedJson(path, UNAVAILABLE);

  if (data === undefined) return null;

  return parseOrThrow(JsonObjectSchema, data, () => new Error(UNAVAILABLE));
};
