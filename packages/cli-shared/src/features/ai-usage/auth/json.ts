import { isRecord } from '@visor/shared/json-shape';
import { readOwnedJson } from '@visor/shared/owned-json.node';

const UNAVAILABLE = 'Usage credential source is unavailable.';

/**
 * A login file's JSON object, or null without one. It reads only a regular file this user owns,
 * without following a link, and throws on anything else rather than reading it as signed out.
 */
export const readJsonFile = (path: string): Record<string, unknown> | null => {
  const data = readOwnedJson(path, UNAVAILABLE);

  if (data === undefined) return null;

  if (!isRecord(data)) throw new Error(UNAVAILABLE);

  return data;
};
