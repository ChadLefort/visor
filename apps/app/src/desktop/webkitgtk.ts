const DRAG_STARTS_PX = 4;

// oxlint-disable-next-line visor/comments -- WebKitGTK applies the page's policy to injected scripts, where other engines don't
/**
 * WebKitGTK holds the scripts Electrobun injects to the page's Content-Security-Policy, which runs
 * only Visor's own files and scripts carrying its nonce, so on Linux none of them run. The host runs
 * them itself as each page commits instead, with stand-ins for the two Electrobun helpers Visor
 * needs: sending to the host through the bridge the native side still installs, and dragging the
 * window by the page's `--electrobun-app-region`.
 */
export const webkitGtkPageScripts = (ids: { window: number; view: number }, preload: string) => {
  if (Object.values(ids).some((id) => !Number.isSafeInteger(id) || id < 1)) {
    throw new Error('Window and webview ids are positive integers.');
  }

  // Visor's page scripts are each their own function, so they nest here and run once per page.
  return `(() => {
    if (window.__durablePageScripts) return;
    Object.defineProperty(window, '__durablePageScripts', { value: true });
    const bridge = window.__electrobunEventBridge || window.__electrobunInternalBridge;
    if (bridge && typeof window.__electrobunSendToHost !== 'function') {
      window.__electrobunWebviewId = ${ids.view};
      window.__electrobunSendToHost = message => setTimeout(() => bridge.postMessage(JSON.stringify({
        id: 'webviewEvent',
        type: 'message',
        payload: { id: ${ids.view}, eventName: 'host-message', detail: JSON.stringify(message) },
      })));
    }
    const internal = window.__electrobunInternalBridge;
    const moveWindow = () => internal?.postMessage(JSON.stringify([JSON.stringify({
      type: 'message',
      id: 'startWindowMove',
      payload: { id: ${ids.window} },
    })]));
    let pressed;
    window.addEventListener('mousedown', event => {
      const region = getComputedStyle(event.target).getPropertyValue('--electrobun-app-region');
      pressed = event.button === 0 && region.trim() === 'drag' ? event : undefined;
    });
    // The window manager takes the pointer once a move starts, so a click or double-click waits for
    // the pointer to go somewhere first.
    window.addEventListener('mousemove', event => {
      if (!pressed || Math.hypot(event.x - pressed.x, event.y - pressed.y) < ${DRAG_STARTS_PX}) return;
      pressed = undefined;
      moveWindow();
    });
    window.addEventListener('mouseup', () => { pressed = undefined; });
    ${preload}
  })();`;
};
