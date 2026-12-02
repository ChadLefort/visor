export type FakeHost = {
  load: (view: HTMLElement, url: string) => void;
  run: (view: HTMLElement, js: string) => void;
  starts?: (view: HTMLElement) => boolean;
};

export const defineFakeWebview = (host?: FakeHost) => {
  const syncs: string[] = [];

  class FakeWebview extends HTMLElement {
    listeners = new Map<string, (event: CustomEvent) => void>();
    started = false;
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
    receive(message: unknown) {
      this.listeners.get('host-message')?.(new CustomEvent('host-message', { detail: message }));
    }
    goBack() {}
    goForward() {}
    reload() {}
    togglePassthrough() {}
    toggleTransparent() {}
    devTools: string[] = [];
    openDevTools() {
      this.devTools.push('open');
    }
    toggleDevTools() {
      this.devTools.push('toggle');
    }
    on(event: string, listener: (event: CustomEvent) => void) {
      this.listeners.set(event, listener);

      // A started view's first page has loaded by the time anything asks.
      if (event === 'dom-ready' && this.started) {
        listener(new CustomEvent('dom-ready', { detail: 'views://internal/index.html' }));
      }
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
