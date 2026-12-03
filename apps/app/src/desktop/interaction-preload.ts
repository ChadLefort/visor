import type { WindowLook } from '@visor/shared/appearance/window-look';

import type { DesktopBrowserBridge, DesktopInstance } from './interactions';
import type { DesktopMenuAction } from './menu';
import { ownedOrigin } from './navigation';

export type DesktopBridgeTokens = { home: string; switching: string };

// The token keeps frames that can reach the Electrobun host bridge from forging requests. Other
// instances get the bridge too, so they can switch back, but only with a token the host accepts
// for switching, so notifications stay with this Mac even if a page reads what it sends.
export const desktopInteractionPreload = (
  origin: string,
  tokens: DesktopBridgeTokens,
  capabilities: DesktopBrowserBridge['capabilities'],
  instances: readonly DesktopInstance[] = [],
) => {
  const exact = JSON.stringify(ownedOrigin(`${origin}/`));

  return `(() => {
    // Electrobun swaps history.pushState and replaceState for versions that drop any address
    // change made within half a second of pressing ⌘, so shortcuts never reached the address
    // bar or Back. Removing them leaves the browser's own.
    if (typeof history === 'object' && typeof document === 'object') {
      const restoreHistory = () => { delete history.pushState; delete history.replaceState; };
      restoreHistory();
      document.addEventListener('DOMContentLoaded', restoreHistory, { once: true });
    }
    const listOf = items => Object.freeze(items
      .filter(item => typeof item?.name === 'string' && typeof item?.url === 'string')
      .map(item => Object.freeze({ ...item })));
    // The window's list as it opened decides whether the page gets the bridge. The host sends the
    // list it has now, which the bridge shows and switches by; a page can hand itself any list,
    // but the host checks every switch against its own.
    let instances = listOf(${JSON.stringify(instances)});
    // The document's own origin: an opaque, CSP-sandboxed page (an artifact) reads "null" here
    // though its address is this Mac's, so it never gets the bridge.
    const here = self.origin;
    const home = here === ${exact};
    if (window !== window.top || (!home && !instances.some(item => item.url === here)) ||
        typeof window.__electrobunSendToHost !== 'function') return;
    const sendToHost = window.__electrobunSendToHost;
    const token = home ? ${JSON.stringify(tokens.home)} : ${JSON.stringify(tokens.switching)};
    const notifications = home && ${JSON.stringify(capabilities.notifications)};
    const windowLook = home && ${JSON.stringify(capabilities.windowLook)};
    // Every page in the window sits under its buttons, an instance's as much as this computer's.
    const frame = ${JSON.stringify(capabilities.frame)};
    const listeners = new Set();
    const menuListeners = new Set();
    const doneListeners = new Set();
    const lookListeners = new Set();
    const instanceListeners = new Set();
    let permission;
    let finishPermission;
    let status;
    let finishStatus;
    let nextMacAction = 0;
    const macActions = new Map();
    let nextDirectory = 0;
    const directories = new Map();
    let nextPaneHost = 0;
    const paneHosts = new Map();
    const send = (kind, payload) => {
      try { sendToHost({token, kind, payload}); return true; }
      catch { return false; }
    };
    // Links to other sites open in the default browser instead of this window, whether the page
    // follows them or calls window.open. Visor's own pages and the instances still load here.
    const elsewhere = value => {
      try {
        const url = new URL(String(value), location.href);
        const listed = [here, ...instances.map(item => item.url)];
        return ['http:', 'https:'].includes(url.protocol) && !listed.includes(url.origin) ? url.href : undefined;
      } catch { return undefined; }
    };
    if (typeof window.addEventListener === 'function') window.addEventListener('click', event => {
      if (event.defaultPrevented || event.button !== 0) return;
      const link = typeof event.target?.closest === 'function' ? event.target.closest('a[href]') : null;
      const url = link && elsewhere(link.href);
      if (url && send('external', url)) event.preventDefault();
    }, true);
    const open = window.open;
    window.open = (value, ...rest) => {
      const url = value === undefined ? undefined : elsewhere(value);
      if (url && send('external', url)) return null;
      return open?.call(window, value, ...rest) ?? null;
    };
    Object.defineProperty(window, 'visorDesktop', { value: Object.freeze({
      capabilities: Object.freeze({ notifications, windowLook, frame }),
      get instances() { return instances; },
      onInstances: listener => { instanceListeners.add(listener); return () => instanceListeners.delete(listener); },
      switchInstance: (url, page) => {
        if (url !== here && instances.some(item => item.url === url))
          send('switch', page ? { url, page } : url);
      },
      dismissNotification: id => { send('dismiss', id); },
      ...(home && frame ? {
        macPermission: action => new Promise((resolve, reject) => {
          const id = ++nextMacAction;
          const timer = setTimeout(() => {
            macActions.delete(id);
            reject(new Error('macOS did not respond. Reopen Visor and try again.'));
          }, 10000);
          macActions.set(id, message => {
            clearTimeout(timer);
            macActions.delete(id);
            if (message.error) reject(new Error(message.error));
            else resolve();
          });
          if (!send('mac-permission', {...action, id})) {
            macActions.get(id)({error: 'Could not reach the Mac app.'});
          }
        }),
        notificationPermission: () => {
          status ??= new Promise(resolve => {
            const timer = setTimeout(() => resolve('unavailable'), 10000);
            finishStatus = value => { clearTimeout(timer); resolve(value); };
            if (!send('permission-status')) finishStatus('unavailable');
          }).finally(() => { status = undefined; finishStatus = undefined; });
          return status;
        },
      } : {}),
      requestNotificationPermission: () => {
        if (!notifications) return Promise.resolve('unavailable');
        permission ??= new Promise(resolve => {
          finishPermission = resolve;
          if (!send('permission')) resolve('unavailable');
        }).finally(() => { permission = undefined; });
        return permission;
      },
      notify: notification => notifications && send('notify', notification),
      onNavigate: listener => { listeners.add(listener); return () => listeners.delete(listener); },
      onNoticesDone: listener => { doneListeners.add(listener); return () => doneListeners.delete(listener); },
      onMenu: listener => { menuListeners.add(listener); return () => menuListeners.delete(listener); },
      placeButtons: spot => { if (spot === 'heading' || spot === 'rail') send('buttons', spot); },
      requestWindowLook: () => { send('look-request'); },
      onWindowLook: listener => { lookListeners.add(listener); return () => lookListeners.delete(listener); },
      setMenuKeys: keys => { send('menu-keys', keys); },
      setMenuViews: views => { send('menu-views', views); },
      clearBrowser: partition => { send('clear-browser', partition); },
      ...(home ? {
        restartBackend: options => { send('restart', options?.confirm === false ? 'now' : 'ask'); },
        setLaunchColors: colors => { send('launch-colors', colors); },
        stopBackend: () => { send('stop'); },
        chooseFolder: () => new Promise(resolve => {
          const id = ++nextDirectory;
          folders.set(id, path => { folders.delete(id); resolve(path || undefined); });
          if (!send('choose-folder', {id})) folders.get(id)(undefined);
        }),
      } : {}),
      // Asks with the page's own origin, which the host answers only while the window still shows it.
      ...(home ? {} : {
        paneHost: () => new Promise(resolve => {
          const id = ++nextPaneHost;
          const finish = address => {
            clearTimeout(timer);
            paneHosts.delete(id);
            resolve(typeof address === 'string' ? address : undefined);
          };
          const timer = setTimeout(() => finish(undefined), 5000);
          paneHosts.set(id, finish);
          if (!send('pane-host', {id, origin: here})) finish(undefined);
        }),
      }),
      ...(windowLook ? { setWindowLook: look => { send('look', look); } } : {})
    }) });
    Object.defineProperty(window, '__durableDesktopReceive', { value: message => {
      if (message.kind === 'permission') finishPermission?.(message.permission);
      if (message.kind === 'permission-status') finishStatus?.(message.permission);
      if (message.kind === 'mac-permission') macActions.get(message.id)?.(message);
      if (message.kind === 'pane-host') paneHosts.get(message.id)?.(message.address);
      if (message.kind === 'choose-folder') folders.get(message.id)?.(typeof message.path === 'string' ? message.path : undefined);
      if (message.kind === 'navigate') for (const listener of listeners) listener(message.target);
      if (message.kind === 'notices-done' && Array.isArray(message.ids)) {
        const ids = message.ids.filter(id => typeof id === 'string');
        for (const listener of doneListeners) listener(ids);
      }
      if (message.kind === 'menu') for (const listener of menuListeners) listener(message.action);
      if (message.kind === 'look') for (const listener of lookListeners) listener(message.look);
      if (message.kind === 'instances' && Array.isArray(message.instances)) {
        instances = listOf(message.instances);
        for (const listener of instanceListeners) listener(instances);
      }
    } });
    // The window may have heard of instances joining or leaving since it opened.
    send('instances-request');
  })();`;
};

const shownPageDelivery = (message: unknown) =>
  `(() => { if (window === window.top) window.__durableDesktopReceive?.(${JSON.stringify(message)}); })();`;

export const desktopMenuDelivery = (action: DesktopMenuAction) =>
  shownPageDelivery({ kind: 'menu', action });

export const desktopLookDelivery = (look: WindowLook) => shownPageDelivery({ kind: 'look', look });

export const desktopInstancesDelivery = (instances: readonly DesktopInstance[]) =>
  shownPageDelivery({ kind: 'instances', instances });

export const desktopInteractionDelivery = (origin: string, message: unknown) =>
  `(() => { if (window === window.top && self.origin === ${JSON.stringify(origin)}) window.__durableDesktopReceive?.(${JSON.stringify(message)}); })();`;
