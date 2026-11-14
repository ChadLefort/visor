/** What stands in for Electrobun's native side: a view's page loading and running the pane's scripts. */
export type FakeHost = {
  load: (view: HTMLElement, url: string) => void;
  run: (view: HTMLElement, js: string) => void;
};

/**
 * Defines a stand-in for Electrobun's `electrobun-webview` tag in this page, noting where each
 * forced sync found a view and keeping the listeners the pane adds. Without a `host`, a view's
 * page never loads.
 */
export const defineFakeWebview = (host?: FakeHost) => {
  const syncs: string[] = [];

  class FakeWebview extends HTMLElement {
    listeners = new Map<string, (event: CustomEvent) => void>();
    loadURL(url: string) {
      host?.load(this, url);
    }
    loadHTML() {
      host?.load(this, 'about:blank');
    }
    executeJavascript(js: string) {
      host?.run(this, js);
    }
    /** Hands the pane what the view's page sent, parsed, as Electrobun's host bridge does. */
    receive(message: unknown) {
      this.listeners.get('host-message')?.(new CustomEvent('host-message', { detail: message }));
    }
    goBack() {}
    goForward() {}
    reload() {}
    togglePassthrough() {}
    toggleDevTools() {}
    on(event: string, listener: (event: CustomEvent) => void) {
      this.listeners.set(event, listener);
    }
    syncDimensions(force?: boolean) {
      if (force) syncs.push(this.style.left);
    }
  }

  customElements.define('electrobun-webview', FakeWebview);

  return { syncs, FakeWebview };
};
