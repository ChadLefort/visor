import * as z from 'zod/mini';

import { isTaskKey } from './tasks/local-tasks';

/** How many conversations, or web links, one todo or event keeps. */
export const MAX_LINKS = 20;

export const unique = (values: string[]) => new Set(values).size === values.length;

/** A todo's or event's chats with one linked to it or taken off. */
export const withChat = (keys: readonly string[] = [], key: string, set: boolean) =>
  set ? [...new Set([...keys, key])] : keys.filter((item) => item !== key);

/** The longest web link a todo or event keeps. */
export const MAX_WEB_URL = 2048;

/** An http or https link, without spaces, control characters or credentials in it. */
const WebUrlSchema = z.url({ protocol: /^https?$/ }).check(
  z.maxLength(MAX_WEB_URL),
  z.refine((value) => {
    if (/[\s\p{Cc}]/u.test(value) || !URL.canParse(value)) return false;

    const url = new URL(value);

    return !url.username && !url.password;
  }),
);

export const WebUrlsSchema = z.array(WebUrlSchema).check(z.maxLength(MAX_LINKS), z.refine(unique));

export const ConversationKeysSchema = z
  .array(z.string().check(z.maxLength(200), z.refine(isTaskKey)))
  .check(z.maxLength(MAX_LINKS), z.refine(unique));
