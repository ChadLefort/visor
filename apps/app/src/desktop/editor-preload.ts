import { editorApiPath } from '@visor/shared/code/paths';

import type { DesktopBridgeTokens } from './interaction-preload';

const editorApi = (origins: readonly string[]) => `{
    home,
    origins: Object.freeze(${JSON.stringify(origins)}),
    preferences: () => call('editor-get'),
    installed: () => call('editor-list'),
    save: value => { clicked(); return call('editor-save', value); },
    open: async selection => {
      clicked();
      if (!read || !selection || typeof selection.folder !== 'string' ||
          (selection.path !== undefined && typeof selection.path !== 'string') ||
          (selection.line !== undefined && (!Number.isSafeInteger(selection.line) || selection.line < 1)))
        throw new Error('Choose a project and a file to open.');
      const query = new URLSearchParams({directory: selection.folder});
      if (selection.path !== undefined) query.set('path', selection.path);
      if (selection.line !== undefined) query.set('line', String(selection.line));
      const response = await read(origin + ${JSON.stringify(editorApiPath('editorTarget') + '?')} + query, {
        credentials: 'same-origin', redirect: 'error', cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      });
      if (self.origin !== origin) throw new Error('The instance changed. Try opening the file again.');
      const value = await response.json();
      if (!response.ok) throw new Error(typeof value?.error === 'string' ? value.error : 'Could not resolve this project or file.');
      await call('editor-open', value);
    },
  }`;

export const desktopEditorPreload = (
  home: string,
  tokens: DesktopBridgeTokens,
  origins: readonly string[],
) => `(() => {
  const home = ${JSON.stringify(home)};
  // The document's own origin, "null" for an opaque, CSP-sandboxed page at one of these addresses.
  const origin = self.origin;
  if (window !== window.top || !${JSON.stringify([home, ...origins])}.includes(origin) ||
      typeof window.__electrobunSendToHost !== 'function') return;
  const token = origin === home ? ${JSON.stringify(tokens.home)} : ${JSON.stringify(tokens.switching)};
  const send = window.__electrobunSendToHost;
  const read = typeof fetch === 'function' ? fetch.bind(globalThis) : undefined;
  const client = crypto.randomUUID();
  const pending = new Map();
  let next = 0;
  const call = (kind, value) => new Promise((resolve, reject) => {
    const id = ++next;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('The desktop editor launcher did not respond. Reopen Visor and try again.'));
    }, 30000);
    pending.set(id, message => {
      clearTimeout(timer);
      pending.delete(id);
      if (message.error) reject(new Error(message.error));
      else resolve(message.value);
    });
    try { send({token, kind, payload: {origin, client, id, value}}); }
    catch { pending.get(id)({error: 'Could not reach the desktop app.'}); }
  });
  const clicked = () => {
    if (typeof navigator !== 'object' || navigator.userActivation?.isActive !== true)
      throw new Error('Use an explicit click or key press to open an editor or save its preferences.');
  };
  Object.defineProperty(window, 'visorEditor', {value: Object.freeze(${editorApi(origins)})});
  Object.defineProperty(window, '__durableEditorReceive', {value: message => { if (message.client === client) pending.get(message.id)?.(message); }});
})();`;

export const desktopEditorDelivery = (origin: string, message: unknown) =>
  `(() => { if (window === window.top && self.origin === ${JSON.stringify(origin)}) window.__durableEditorReceive?.(${JSON.stringify(message)}); })();`;
