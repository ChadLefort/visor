import * as z from 'zod/mini';

/** A navigation to this address under the app's origin is how the backend tells which view a target is. */
export const PANE_CHECK_PATH = '/api/pane-check';

export const PANE_CHECK_WAIT_MS = 3000;

const PaneNonceSchema = z.string().check(z.regex(/^[0-9a-f]{32}$/));

export const PaneSeenSchema = z.object({
  nonce: PaneNonceSchema,
  view: z.int().check(z.gte(0)),
  partition: z.nullable(z.string().check(z.maxLength(200))),
});

export type PaneSeen = z.output<typeof PaneSeenSchema>;

export const paneCheckUrl = (origin: string, nonce: string) =>
  `${origin}${PANE_CHECK_PATH}/${nonce}`;

/** The nonce a check address's path names, or nothing for any other path. */
export const paneCheckPathNonce = (path: string) => {
  const prefix = `${PANE_CHECK_PATH}/`;
  const nonce = PaneNonceSchema.safeParse(path.startsWith(prefix) ? path.slice(prefix.length) : '');

  return nonce.success ? nonce.data : undefined;
};

/** The nonce of a check address under `origin`, or nothing for any other address. */
export const paneCheckNonce = (url: string, origin: string) => {
  const parsed = URL.parse(url);

  return parsed?.origin === origin ? paneCheckPathNonce(parsed.pathname) : undefined;
};
