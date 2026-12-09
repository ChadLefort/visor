import * as z from 'zod/mini';

import { isTaskKey } from '../tasks/local-tasks';
import { WebUrlSchema } from '../wire';

export const MAX_LINKS = 20;

export const unique = (values: string[]) => new Set(values).size === values.length;

export const withChat = (keys: readonly string[] = [], key: string, set: boolean) =>
  set ? [...new Set([...keys, key])] : keys.filter((item) => item !== key);

export const MAX_WEB_URL = 2048;

export const LinkUrlSchema = WebUrlSchema.check(z.maxLength(MAX_WEB_URL));

export const WebUrlsSchema = z.array(LinkUrlSchema).check(z.maxLength(MAX_LINKS), z.refine(unique));

export const ConversationKeysSchema = z
  .array(z.string().check(z.maxLength(200), z.refine(isTaskKey)))
  .check(z.maxLength(MAX_LINKS), z.refine(unique));
