/** Views whose path can name a chat or ticket. */
export const ITEM_PATHS = {
  chat: '/chat/$key',
  projects: '/projects/$key',
  conversation: '/development/$key',
} as const;

export type ItemView = keyof typeof ITEM_PATHS;

/**
 * A conversation's own page: a ticket's under Development, and a chat's under Projects when it works
 * in a repository and under Chat when it doesn't, as the app opens them.
 */
export const itemPage = (item: { key: string; kind: string; repository?: string }) =>
  ITEM_PATHS[item.kind !== 'chat' ? 'conversation' : item.repository ? 'projects' : 'chat'].replace(
    '$key',
    item.key,
  );

/** Whether a view's path names a chat or ticket. */
export const carriesItem = (view: string): view is ItemView => Object.hasOwn(ITEM_PATHS, view);

const ITEM_PAGE = new RegExp(
  `^(${Object.values(ITEM_PATHS)
    .map((path) => path.replace('$key', '[\\w-]+'))
    .join('|')})$`,
);

/** Whether a page is a chat's or ticket's own, like `/chat/abc`. */
export const isItemPage = (page: string) => ITEM_PAGE.test(page);

const SETTINGS_PATH = /^\/settings(\/[a-z][a-z-]{0,63})?$/;

// Like the `data-setting-id` values, as `linkedBrowserPane` or `instances.name`.
const SETTING_ID = /^[a-z][\w.]{0,199}$/i;

export const settingsPage = (page: string) => {
  const mark = page.indexOf('?');
  const path = mark === -1 ? page : page.slice(0, mark);

  if (!SETTINGS_PATH.test(path)) return undefined;

  const setting = mark === -1 ? null : new URLSearchParams(page.slice(mark + 1)).get('setting');

  return setting !== null && SETTING_ID.test(setting) ? `${path}?setting=${setting}` : path;
};

/** Notifications open conversation routes; project navigation keeps its own project context. */
export const NOTIFICATION_ITEM_PATTERN = `^(${[ITEM_PATHS.conversation, ITEM_PATHS.chat]
  .map((path) => path.slice(0, path.indexOf('/$key')))
  .join('|')})/([^/]+)$`;

export const WORKER_MESSAGE = {
  ticket: 'visor-open-ticket',
  page: 'visor-open-page',
  instance: 'visor-open-instance',
} as const;

export const INSTANCE_QUERY = 'instance';

/**
 * API paths, which the API checks itself, so servers bringing a key can reach it with no Origin. The
 * API is never a page: artifacts and uploads it serves are their own sandboxed documents.
 */
export const isApiPath = (path: string) => path.startsWith('/api/');

/** Where the app serves its icon at a size. */
export const pwaIconPath = (size: number) => `/pwa/icon-${size}.png`;

/** The iPhone's home screen icon. */
export const TOUCH_ICON = pwaIconPath(180);

/** The one public asset, which another instance's offline page loads to see whether this one answers. */
export const APP_ICON = pwaIconPath(192);

/** The icon notifications show: the desktop app's own, so they look the same from the browser. */
export const NOTIFICATION_ICON = '/pwa/notification-icon.png';

/** The native menu dispatches these same command IDs to the open page. */
export const SHELL_COMMANDS = {
  palette: { id: 'palette', menuLabel: 'Command Menu' },
  sidebar: { id: 'sidebar', menuLabel: 'Toggle Sidebar' },
  terminal: { id: 'terminal', menuLabel: 'Toggle Terminal' },
  details: { id: 'details', menuLabel: 'Toggle Run Details' },
  focus: { id: 'focus', menuLabel: 'Focus Conversation' },
} as const;
