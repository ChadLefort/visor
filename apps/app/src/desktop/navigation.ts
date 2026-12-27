import { isApiPath } from '@visor/shared/navigation/web-shell';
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
  ) {
    throw new Error('Desktop requires an explicit loopback origin.');
  }

  return url.origin;
};

export const classifyNavigation = (
  value: unknown,
  origin: string,
): 'owned' | 'external' | 'reject' => {
  if (typeof value !== 'string') return 'reject';

  for (const character of value) {
    if (character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127 || character === '\\') {
      return 'reject';
    }
  }

  const url = webUrl(value);

  if (!url) return 'reject';

  return url.origin === origin ? 'owned' : 'external';
};

// There are no other windows, so another site opens in the browser and an instance's page loads
// here. Electrobun turns a ⌘-click on a link into a new-window event, and the page sends the rest.
// What the API serves, like an artifact or an upload, opens in the browser too: shown here, it would
// be the window's page, where the preloads run.
export const linkTarget = (
  url: unknown,
  origin: string,
  instances: readonly { url: string }[],
): { opens: 'here' | 'elsewhere'; url: string } | undefined => {
  if (typeof url !== 'string' || classifyNavigation(url, origin) === 'reject') return undefined;

  const target = new URL(url);

  const listed =
    target.origin === origin || instances.some((instance) => instance.url === target.origin);

  return { opens: listed && !isApiPath(target.pathname) ? 'here' : 'elsewhere', url };
};

// oxlint-disable-next-line visor/comments -- Electrobun reports a loaded page after its own scripts ran
// An instance linked since the window opened gets the bridge then, so what the API serves never
// counts: an artifact's scripts could already have passed it off as the instance.
export const joinedPage = (
  url: unknown,
  opened: readonly { url: string }[],
  instances: readonly { url: string }[],
) => {
  const target = typeof url === 'string' ? URL.parse(url) : null;
  const isIt = (instance: { url: string }) => instance.url === target?.origin;

  return (
    target !== null && !isApiPath(target.pathname) && instances.some(isIt) && !opened.some(isIt)
  );
};

// Native rules are evaluated before navigation; will-navigate is only a notification.
export const navigationRuleList = (origin: string, instances: readonly string[] = []) => [
  '^*',
  `${ownedOrigin(`${origin}/`)}/*`,
  ...instances.flatMap((url) => (url === origin ? [] : [`${url}/*`])),
];

export const nativeNavigationRules = (origin: string, instances: readonly string[] = []) =>
  JSON.stringify(navigationRuleList(origin, instances));

export const launchNavigationRules = (origin: string, instances: readonly string[] = []) =>
  JSON.stringify([...navigationRuleList(origin, instances), 'about:blank']);
