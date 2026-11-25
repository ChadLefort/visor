/**
 * Where each part of Visor sends error reports. These are Sentry's public client keys, which can
 * only send events, so a release build carries them. A run from source uses only the environment's.
 */
const BUILT_IN = {
  server:
    'https://16a9b062a3c49b66517d4774118d1784@o4512487897694208.ingest.de.sentry.io/4512487908900944',
  web: 'https://dc0a3d476f23ea44251508d9e5072bd3@o4512487897694208.ingest.de.sentry.io/4512487909032016',
  ios: 'https://c71432b94f8a10d446e115d389945a4b@o4512487897694208.ingest.de.sentry.io/4512487909228624',
} as const;

const VARIABLES = {
  server: 'VISOR_SENTRY_DSN_SERVER',
  web: 'VISOR_SENTRY_DSN_WEB',
  ios: 'VISOR_SENTRY_DSN_IOS',
} as const;

type Part = keyof typeof BUILT_IN;

const valid = (dsn: string | undefined) =>
  dsn && URL.parse(dsn.trim())?.protocol === 'https:' ? dsn.trim() : undefined;

/** Each part's address: the environment's, else a release build's own, else none. */
export const sentryAddresses = (
  env: NodeJS.ProcessEnv,
  release: boolean,
): Partial<Record<Part, string>> =>
  Object.fromEntries(
    (Object.keys(BUILT_IN) as Part[]).flatMap((part) => {
      const dsn = valid(env[VARIABLES[part]]) ?? (release ? BUILT_IN[part] : undefined);

      return dsn ? [[part, dsn]] : [];
    }),
  );
