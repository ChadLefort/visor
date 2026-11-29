/** What stands in for Electrobun's native side: a view's page loading and running the pane's scripts. */
export type FakeHost = {
  load: (view: HTMLElement, url: string) => void;
  run: (view: HTMLElement, js: string) => void;
  /** Whether a new view gets a browser and reports its first page loaded; it does unless told. */
  starts?: (view: HTMLElement) => boolean;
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
    // Whether this view got a browser, decided as it joins the page.
    started = false;
    /** What Electrobun cut out of the view at its last forced sync: a box per element its masks match. */
    holes: DOMRect[] = [];
    connectedCallback() {
      this.started = host?.starts?.(this) ?? true;
    }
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
    toggleTransparent() {}
    toggleDevTools() {}
    on(event: string, listener: (event: CustomEvent) => void) {
      this.listeners.set(event, listener);

      // A started view's first page has loaded by the time anything asks.
      if (event === 'dom-ready' && this.started)
        listener(new CustomEvent('dom-ready', { detail: 'views://internal/index.html' }));
    }
    syncDimensions(force?: boolean) {
      if (!force) return;

      syncs.push(this.style.left);

      const selectors = (this.getAttribute('masks') ?? '').split(',').filter(Boolean);

      this.holes = selectors
        .flatMap((selector) => [...document.querySelectorAll(selector.trim())])
        .map((element) => element.getBoundingClientRect());
    }
  }

  customElements.define('electrobun-webview', FakeWebview);

  return { syncs, FakeWebview };
};
