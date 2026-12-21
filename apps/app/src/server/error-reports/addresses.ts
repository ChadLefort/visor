import { objectKeys } from '@visor/shared/object-keys';

// Public Sentry ingest DSNs shipped in release builds; source runs only use env overrides.
const BUILT_IN = {
  server:
    'https://16a9b062a3c49b66517d4774118d1784@o4512487897694208.ingest.de.sentry.io/4512487908900944',
  web: 'https://dc0a3d476f23ea44251508d9e5072bd3@o4512487897694208.ingest.de.sentry.io/4512487909032016',
  ios: 'https://c71432b94f8a10d446e115d389945a4b@o4512487897694208.ingest.de.sentry.io/4512487909228624',
  mac: 'https://d408536a96c30f3ddf6db8f0e378512d@o4512487897694208.ingest.de.sentry.io/4512642090401872',
} as const;

const VARIABLES = {
  server: 'VISOR_SENTRY_DSN_SERVER',
  web: 'VISOR_SENTRY_DSN_WEB',
  ios: 'VISOR_SENTRY_DSN_IOS',
  mac: 'VISOR_SENTRY_DSN_MAC',
} as const;

type Part = keyof typeof BUILT_IN;

const valid = (dsn: string | undefined) =>
  dsn && URL.parse(dsn.trim())?.protocol === 'https:' ? dsn.trim() : undefined;

export const sentryAddresses = (
  env: NodeJS.ProcessEnv,
  release: boolean,
): Partial<Record<Part, string>> =>
  Object.fromEntries(
    objectKeys(BUILT_IN).flatMap((part) => {
      const dsn = valid(env[VARIABLES[part]]) ?? (release ? BUILT_IN[part] : undefined);

      return dsn ? [[part, dsn]] : [];
    }),
  );
