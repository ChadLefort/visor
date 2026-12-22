import type { Ticket } from '../chats/ticket';
import { sectionOf } from '../sections/sections';
import type { SectionId } from '../sections/sections';

export const ITEM_PATHS = {
  chat: '/chat/$key',
  work: '/work/$key',
} as const;

export type ItemView = keyof typeof ITEM_PATHS;

// oxlint-disable-next-line visor/comments -- other instances keep the page paths they were sent
// Work pages before Development and Projects became Work, which the redirect routes still open.
const LEGACY_WORK_PATHS = ['/development/$key', '/projects/$key'] as const;

export const conversationPage = (view: ItemView, key: string) =>
  ITEM_PATHS[view].replace('$key', encodeURIComponent(key));

export const keyPage = (key: string) =>
  conversationPage(key.startsWith('chat-') ? 'chat' : 'work', key);

export const codePage = (folder: string) => `/code?${new URLSearchParams({ folder })}`;

export const actionsRunPage = (repository: string, id: number) =>
  `/github/${repository}/actions/runs/${id}`;

export const sectionView = (id: SectionId): ItemView => (id === 'chats' ? 'chat' : 'work');

export const itemPage = (
  item: Pick<Ticket, 'key'> & Partial<Pick<Ticket, 'kind' | 'repository'>>,
) => conversationPage(sectionView(sectionOf(item)), item.key);

export const carriesItem = (view: string): view is ItemView => Object.hasOwn(ITEM_PATHS, view);

const ITEM_PAGE = new RegExp(
  `^(${[...Object.values(ITEM_PATHS), ...LEGACY_WORK_PATHS]
    .map((path) => path.replace('$key', String.raw`[\w-]+`))
    .join('|')})$`,
);

export const isItemPage = (page: string) => ITEM_PAGE.test(page);

const SETTINGS_PATH = /^\/settings(\/[a-z][a-z-]{0,63})?$/;

const SETTING_ID = /^[a-z][\w.]{0,199}$/i;

export const settingsPage = (page: string) => {
  const mark = page.indexOf('?');
  const path = mark === -1 ? page : page.slice(0, mark);

  if (!SETTINGS_PATH.test(path)) return undefined;

  const setting = mark === -1 ? null : new URLSearchParams(page.slice(mark + 1)).get('setting');

  return setting !== null && SETTING_ID.test(setting) ? `${path}?setting=${setting}` : path;
};

export const NOTIFICATION_ITEM_PATTERN = `^(${[ITEM_PATHS.work, ITEM_PATHS.chat]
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

export const pwaIconPath = (size: number) => `/pwa/icon-${size}.png`;

export const TOUCH_ICON = pwaIconPath(180);

/** The one public asset, which another instance's offline page loads to see whether this one answers. */
export const APP_ICON = pwaIconPath(192);

export const NOTIFICATION_ICON = '/pwa/notification-icon.png';

export const SHELL_COMMANDS = {
  palette: { id: 'palette', menuLabel: 'Command Menu' },
  sidebar: { id: 'sidebar', menuLabel: 'Toggle Sidebar' },
  terminal: { id: 'terminal', menuLabel: 'Toggle Terminal' },
  details: { id: 'details', menuLabel: 'Toggle Run Details' },
  focus: { id: 'focus', menuLabel: 'Focus Conversation' },
} as const;
