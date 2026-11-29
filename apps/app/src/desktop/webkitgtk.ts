/**
 * WebKitGTK holds the scripts Electrobun injects to the page's Content-Security-Policy, which runs
 * only Visor's own files and scripts carrying its nonce, so on Linux none of them run. The host runs
 * them itself as each page commits instead, with a stand-in for the one Electrobun helper Visor's
 * scripts use: sending to the host through the bridge the native side still installs.
 */
export const webkitGtkPageScripts = (webviewId: number, preload: string) => {
  if (!Number.isSafeInteger(webviewId) || webviewId < 1) {
    throw new Error('A webview id is a positive integer.');
  }

  // Visor's page scripts are each their own function, so they nest here and run once per page.
  return `(() => {
    if (window.__durablePageScripts) return;
    Object.defineProperty(window, '__durablePageScripts', { value: true });
    const bridge = window.__electrobunEventBridge || window.__electrobunInternalBridge;
    if (bridge && typeof window.__electrobunSendToHost !== 'function') {
      window.__electrobunWebviewId = ${webviewId};
      window.__electrobunSendToHost = message => setTimeout(() => bridge.postMessage(JSON.stringify({
        id: 'webviewEvent',
        type: 'message',
        payload: { id: ${webviewId}, eventName: 'host-message', detail: JSON.stringify(message) },
      })));
    }
    ${preload}
  })();`;
};
