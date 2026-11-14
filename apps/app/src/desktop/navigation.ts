import { webUrl } from '@visor/shared/wire';

export const ownedOrigin = (value: string) => {
  const url = new URL(value);

  if (
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    !url.port ||
    url.username ||
    url.password ||
    url.href !== `${url.origin}/`
  )
    throw new Error('Desktop requires an explicit loopback origin.');

  return url.origin;
};

export const classifyNavigation = (
  value: unknown,
  origin: string,
): 'owned' | 'external' | 'reject' => {
  if (typeof value !== 'string') return 'reject';

  for (const character of value) {
    if (character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127 || character === '\\')
      return 'reject';
  }

  const url = webUrl(value);

  if (!url) return 'reject';

  return url.origin === origin ? 'owned' : 'external';
};

// Native rules are evaluated before navigation; will-navigate is only a notification.
export const nativeNavigationRules = (origin: string, instances: readonly string[] = []) =>
  JSON.stringify([
    '^*',
    `${ownedOrigin(`${origin}/`)}/*`,
    ...instances.flatMap((url) => (url === origin ? [] : [`${url}/*`])),
  ]);

/**
 * While the window shows its own launch page, loaded as `about:blank`, before the app's page; the
 * window swaps these for `nativeNavigationRules` before it loads the app.
 */
export const launchNavigationRules = (origin: string, instances: readonly string[] = []) =>
  JSON.stringify([...JSON.parse(nativeNavigationRules(origin, instances)), 'about:blank']);
