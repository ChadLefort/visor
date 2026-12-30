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
    const instanceListeners = new Set();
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
      notify: notification => notifications && send('notify', notification),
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
    }) });
    Object.defineProperty(window, '__durableDesktopReceive', { value: message => {
      if (message.kind === 'choose-folder') answer(message);
      if (message.kind === 'instances' && Array.isArray(message.instances)) {
        instances = listOf(message.instances);
        for (const listener of instanceListeners) listener(instances);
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
