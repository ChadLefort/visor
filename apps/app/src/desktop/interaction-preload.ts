import { QUIET_START } from '~/web/pwa/launch-protocol';

import { bridgeCalls, bridgePrologue } from './host-bridge';
import type { DesktopBridgePreloadTokens } from './host-bridge';
import type { DesktopInstance, HostCapabilities } from './interactions';
import { ownedOrigin } from './navigation';

// The token keeps frames that can reach the Electrobun host bridge from forging requests. Other
// instances get the bridge too, so they can switch back, but only with a token the host accepts
// for switching, so notifications stay with this Mac even if a page reads what it sends.
export const desktopInteractionPreload = (
  origin: string,
  tokens: DesktopBridgePreloadTokens,
  capabilities: HostCapabilities,
  instances: readonly DesktopInstance[] = [],
) => `(() => {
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
    let instances = listOf(${JSON.stringify(instances)});${bridgePrologue(
      ownedOrigin(`${origin}/`),
      instances.map((instance) => instance.url),
      tokens,
    )}
    if ('visorDesktop' in window) return;${bridgeCalls}
    if (!isHome && typeof document === 'object' && document.documentElement) {
      document.documentElement.dataset[${JSON.stringify(QUIET_START)}] = '';
    }
    const notifications = isHome && ${JSON.stringify(capabilities.notifications)};
    const listeners = new Set();
    const doneListeners = new Set();
    const instanceListeners = new Set();
    const switchListeners = new Set();
    let permission;
    let finishPermission;
    let status;
    let finishStatus;
    const send = (kind, payload) => {
      try { sendToHost({token, kind, payload}); return true; }
      catch { return false; }
    };
    // Links to other sites open in the default browser instead of this window, whether the page
    // follows them or calls window.open. Visor's own pages and the instances still load here, and
    // the app opens the ones meant for a new window where it doesn't hear of those itself.
    const handOver = (value, newWindow) => {
      try {
        const url = new URL(String(value), location.href);
        if (!['http:', 'https:'].includes(url.protocol)) return false;
        if (![here, ...instances.map(item => item.url)].includes(url.origin)) return send('external', url.href);
        return newWindow && ${!capabilities.popups} && send('new-window', url.href);
      } catch { return false; }
    };
    const follow = (event, button, wantsWindow) => {
      if (event.defaultPrevented || event.button !== button) return;
      const link = typeof event.target?.closest === 'function' ? event.target.closest('a[href]') : null;
      if (link && handOver(link.href, !link.download && wantsWindow(link))) event.preventDefault();
    };
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('click', event => follow(event, 0,
        link => link.target === '_blank' || event.ctrlKey || event.shiftKey), true);
      if (${!capabilities.popups}) window.addEventListener('auxclick', event => follow(event, 1, () => true), true);
    }
    const open = window.open;
    window.open = (value, ...rest) => {
      if (value !== undefined && handOver(value, true)) return null;
      return open?.call(window, value, ...rest) ?? null;
    };
    Object.defineProperty(window, 'visorDesktop', { value: Object.freeze({
      capabilities: Object.freeze({ notifications, windowControls: ${JSON.stringify(capabilities.windowControls)}, pane: ${JSON.stringify(capabilities.pane)}, background: ${JSON.stringify(capabilities.background)} }),
      get instances() { return instances; },
      onInstances: listener => { instanceListeners.add(listener); return () => instanceListeners.delete(listener); },
      switchInstance: (url, page) => {
        if (url !== here && instances.some(item => item.url === url))
          send('switch', page ? { url, page } : url);
      },
      reportPage: page => { if (typeof page === 'string') send('page', { origin: here, page }); },
      onSwitchStatus: listener => { switchListeners.add(listener); return () => switchListeners.delete(listener); },
      dismissNotification: id => { send('dismiss', id); },
      ...(notifications ? {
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
      clearBrowser: partition => { send('clear-browser', partition); },
      ...(${JSON.stringify(capabilities.windowControls)} ? { quit: () => { send('quit'); } } : {}),
      ...(isHome ? {
        restartBackend: options => { send('restart', options?.confirm === false ? 'now' : 'ask'); },
        setLaunchColors: colors => { send('launch-colors', colors); },
        stopBackend: () => { send('stop'); },
        instancesSaved: () => { send('instances-request'); },
      } : {}),
      ...(isHome && ${JSON.stringify(capabilities.chooseFolder)} ? {
        chooseFolder: () => ask('choose-folder', {}, {})
          .then(reply => (typeof reply.path === 'string' && reply.path) || undefined),
      } : {}),
      ...(isHome && ${JSON.stringify(capabilities.working)} ? {
        setWorking: count => { send('working', count); },
      } : {}),
      ...(isHome && ${JSON.stringify(capabilities.connectNetwork)} ? {
        connectNetwork: () => { send('connect-network'); },
      } : {}),
      // Asks with the page's own origin, which the host answers only while the window still shows it.
      ...(isHome ? {} : {
        paneHost: () => ask('pane-host', {origin: here}, {}, 5000)
          .then(reply => (typeof reply.address === 'string' ? reply.address : undefined)),
      }),
    }) });
    Object.defineProperty(window, '__durableDesktopReceive', { value: message => {
      if (message.kind === 'permission') finishPermission?.(message.permission);
      if (message.kind === 'permission-status') finishStatus?.(message.permission);
      if (['choose-folder', 'pane-host'].includes(message.kind)) answer(message);
      if (message.kind === 'navigate') for (const listener of listeners) listener(message.target);
      if (message.kind === 'notices-done' && Array.isArray(message.ids)) {
        const ids = message.ids.filter(id => typeof id === 'string');
        for (const listener of doneListeners) listener(ids);
      }
      if (message.kind === 'instances' && Array.isArray(message.instances)) {
        instances = listOf(message.instances);
        for (const listener of instanceListeners) listener(instances);
      }
      if (message.kind === 'switch-status' && message.status) {
        for (const listener of switchListeners) listener(message.status);
      }
    } });
    // The window may have heard of instances joining or leaving since it opened.
    send('instances-request');
    if (typeof window.dispatchEvent === 'function' && typeof Event === 'function') {
      window.dispatchEvent(new Event('visor:desktop-ready'));
    }
  })();`;

const shownPageDelivery = (message: unknown) =>
  `(() => { if (window === window.top) window.__durableDesktopReceive?.(${JSON.stringify(message)}); })();`;

export const desktopInstancesDelivery = (instances: readonly DesktopInstance[]) =>
  shownPageDelivery({ kind: 'instances', instances });
