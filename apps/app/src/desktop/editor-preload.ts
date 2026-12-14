import { editorApiPath } from '@visor/shared/code/paths';

import { bridgeCalls, bridgePrologue } from './host-bridge';
import type { DesktopBridgePreloadTokens } from './host-bridge';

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
      const query = new URLSearchParams({folder: selection.folder});
      if (selection.path !== undefined) query.set('path', selection.path);
      if (selection.line !== undefined) query.set('line', String(selection.line));
      const response = await read(here + ${JSON.stringify(editorApiPath('editorTarget') + '?')} + query, {
        credentials: 'same-origin', redirect: 'error', cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      });
      if (self.origin !== here) throw new Error('The instance changed. Try opening the file again.');
      const value = await response.json();
      if (!response.ok) throw new Error(typeof value?.error === 'string' ? value.error : 'Could not resolve this project or file.');
      await call('editor-open', value);
    },
  }`;

export const desktopEditorPreload = (
  home: string,
  tokens: DesktopBridgePreloadTokens,
  origins: readonly string[],
) => `(() => {
  const home = ${JSON.stringify(home)};${bridgePrologue(home, origins, tokens)}
  if ('visorEditor' in window) return;${bridgeCalls}
  const read = typeof fetch === 'function' ? fetch.bind(globalThis) : undefined;
  const client = crypto.randomUUID();
  const call = (kind, value) => ask(kind, {origin: here, client, value},
    {error: 'Could not reach the desktop app.'}, 30000,
    {error: 'The desktop editor launcher did not respond. Reopen Visor and try again.'},
  ).then(reply => {
    if (reply.error) throw new Error(reply.error);
    return reply.value;
  });
  const clicked = () => {
    if (typeof navigator !== 'object' || navigator.userActivation?.isActive !== true)
      throw new Error('Use an explicit click or key press to open an editor or save its preferences.');
  };
  Object.defineProperty(window, 'visorEditor', {value: Object.freeze(${editorApi(origins)})});
  Object.defineProperty(window, '__durableEditorReceive', {value: message => { if (message.client === client) answer(message); }});
})();`;
