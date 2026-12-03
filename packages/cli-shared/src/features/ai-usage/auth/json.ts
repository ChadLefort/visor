import { readOwnedJson } from '@visor/shared/profile/owned-json.node';
import { JsonObjectSchema, parseOrThrow } from '@visor/shared/wire';

const UNAVAILABLE = 'Usage credential source is unavailable.';

/**
 * A login file's JSON object, or null without one. It reads only a regular file this user owns,
 * without following a link, and throws on anything else rather than reading it as signed out.
 */
export const readJsonFile = (path: string): Record<string, unknown> | null => {
  const data = readOwnedJson(path, UNAVAILABLE);

  if (data === undefined) return null;

  return parseOrThrow(JsonObjectSchema, data, () => new Error(UNAVAILABLE));
};
