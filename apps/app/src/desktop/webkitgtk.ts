// oxlint-disable-next-line visor/comments -- WebKitGTK applies the page's policy to injected scripts, where other engines don't
/**
 * WebKitGTK holds the scripts Electrobun injects to the page's Content-Security-Policy, which runs
 * only Visor's own files and scripts carrying its nonce, so on Linux none of them run. The host runs
 * them itself as each page commits instead, with a stand-in for the Electrobun helper Visor needs,
 * which sends to the host through the bridge the native side still installs.
 */
export const webkitGtkPageScripts = (view: number, preload: string) => {
  if (!Number.isSafeInteger(view) || view < 1) {
    throw new Error('A webview id is a positive integer.');
  }

  return `(() => {
    if (window.__durablePageScripts) return;
    Object.defineProperty(window, '__durablePageScripts', { value: true });
    const bridge = window.__electrobunEventBridge || window.__electrobunInternalBridge;
    if (bridge && typeof window.__electrobunSendToHost !== 'function') {
      window.__electrobunWebviewId = ${view};
      window.__electrobunSendToHost = message => setTimeout(() => bridge.postMessage(JSON.stringify({
        id: 'webviewEvent',
        type: 'message',
        payload: { id: ${view}, eventName: 'host-message', detail: JSON.stringify(message) },
      })));
    }
    ${preload}
  })();`;
};
