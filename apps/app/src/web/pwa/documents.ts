import { TOUCH_ICON_MARK } from '@visor/brand/image.node';
import { LAUNCH_BACKGROUND } from '@visor/brand/palette';
import {
  INSTANCE_QUERY,
  NOTIFICATION_ICON,
  NOTIFICATION_ITEM_PATTERN,
  pwaIconPath,
  WORKER_MESSAGE,
} from '@visor/shared/navigation/web-shell';
import { NOTICE_PATH } from '@visor/shared/notifications/notices';
import { PUSH_ROUTES } from '@visor/shared/notifications/push';

import { offlineCsp, offlineHtml } from './offline-page';
import { themeColorMeta } from './theme-color';

/** Icon size to mark width. iOS only rounds the 180 home screen icon, so its sphere fills more; the maskable ones stay in the central circle. */
export const ICON_MARKS = { 180: TOUCH_ICON_MARK, 192: 128, 512: 448 } as const;

export const manifest = {
  id: '/',
  name: 'Visor',
  short_name: 'Visor',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: LAUNCH_BACKGROUND,
  theme_color: themeColorMeta.content,
  icons: [192, 512].map((size) => ({
    src: pwaIconPath(size),
    sizes: `${size}x${size}`,
    type: 'image/png',
    purpose: 'any maskable',
  })),
};

// No lifecycle takeover: an update waits until existing app windows close.
export const serviceWorker = `const offlineHtml = ${JSON.stringify(offlineHtml)};
const APP_PAGE = new RegExp(${JSON.stringify(NOTIFICATION_ITEM_PATTERN)});
const NOTICE_PATH = new RegExp(${JSON.stringify(NOTICE_PATH.source)});
const text = (value) => (typeof value === 'string' ? value : '');
const serverPath = (path) => path === '/api' || path.startsWith('/api/') || path === '/auth' || path.startsWith('/auth/');
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch {}
  event.waitUntil(self.registration.showNotification(text(data.title) || 'Visor', {
    body: text(data.body),
    tag: text(data.tag) || undefined,
    icon: ${JSON.stringify(NOTIFICATION_ICON)},
    data: { url: text(data.url) }
  }));
});
const dismissed = (event) => {
  const tag = text(event.notification.tag);
  if (!tag) return;
  event.waitUntil(fetch(${JSON.stringify(`/api${PUSH_ROUTES.dismissed}`)}, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [tag] })
  }).then((response) => response.body?.cancel()).catch(() => {}));
};
self.addEventListener('notificationclose', dismissed);
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  dismissed(event);
  const value = event.notification.data?.url;
  if (typeof value !== 'string') return;
  let url;
  try { url = new URL(value, self.location.origin); } catch { return; }
  const page = APP_PAGE.exec(url.pathname);
  const here = url.origin === self.location.origin;
  // A push never carries a Rex pane, so this is all of the shared rule a tap needs.
  if (!NOTICE_PATH.test(url.pathname + url.search) || serverPath(url.pathname) || (!here && url.protocol !== 'https:')) return;
  // Tickets, chats and reminders open through the app's router, so a draft in the open window survives.
  const ticket = here && page ? decodeURIComponent(page[2]) : undefined;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = windows.find((item) => new URL(item.url).origin === self.location.origin);
    // Another instance's page opens inside this app, not in a Safari sheet.
    if (!here && app) {
      app.postMessage({ type: ${JSON.stringify(WORKER_MESSAGE.instance)}, url: url.href });
      await app.focus();
    } else if (!here) {
      await self.clients.openWindow(${JSON.stringify('/?' + INSTANCE_QUERY + '=')} + encodeURIComponent(url.href));
    } else if (app && ticket) {
      app.postMessage({ type: ${JSON.stringify(WORKER_MESSAGE.ticket)}, ticket });
      await app.focus();
    } else if (app) {
      app.postMessage({ type: ${JSON.stringify(WORKER_MESSAGE.page)}, path: url.pathname + url.search });
      await app.focus();
    } else {
      await self.clients.openWindow(url.href);
    }
  })());
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.method !== 'GET' || request.mode !== 'navigate') return;
  if (serverPath(url.pathname)) return;
  const offline = () => new Response(offlineHtml, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': ${JSON.stringify(offlineCsp)},
      'X-Content-Type-Options': 'nosniff'
    }
  });
  // A proxy in front answers 502 to 504 while the backend is down or restarting.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  event.respondWith(fetch(request, { cache: 'no-store', signal: controller.signal })
    .then((response) => {
      if (response.status >= 502 && response.status <= 504) {
        void response.body?.cancel().catch(() => {});
        return offline();
      }
      return response;
    })
    .catch(offline)
    .finally(() => clearTimeout(timer)));
});
`;
