/** Views whose path can name a chat or ticket. */
export const ITEM_PATHS = {
  chat: '/chat/$key',
  projects: '/projects/$key',
  conversation: '/development/$key',
} as const;

export type ItemView = keyof typeof ITEM_PATHS;

/** Whether a view's path names a chat or ticket. */
export const carriesItem = (view: string): view is ItemView => Object.hasOwn(ITEM_PATHS, view);

const ITEM_PAGE = new RegExp(
  `^(${Object.values(ITEM_PATHS)
    .map((path) => path.replace('$key', '[\\w-]+'))
    .join('|')})$`,
);

/** Whether a page is a chat's or ticket's own, like `/chat/abc`. */
export const isItemPage = (page: string) => ITEM_PAGE.test(page);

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
