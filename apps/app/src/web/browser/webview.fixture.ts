export type FakeHost = {
  load: (view: HTMLElement, url: string) => void;
  run: (view: HTMLElement, js: string) => void;
  starts?: (view: HTMLElement) => boolean;
};

let activeHost: FakeHost | undefined;
let activeSyncs: string[] = [];

class FakeWebview extends HTMLElement {
  listeners = new Map<string, (event: CustomEvent) => void>();
  started = false;
  holes: DOMRect[] = [];
  connectedCallback() {
    this.started = activeHost?.starts?.(this) ?? true;
  }
  loadURL(url: string) {
    activeHost?.load(this, url);
  }
  loadHTML() {
    activeHost?.load(this, 'about:blank');
  }
  executeJavascript(js: string) {
    activeHost?.run(this, js);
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

    activeSyncs.push(this.style.left);

    const selectors = (this.getAttribute('masks') ?? '').split(',').filter(Boolean);

    this.holes = selectors
      .flatMap((selector) => [...document.querySelectorAll(selector.trim())])
      .map((element) => element.getBoundingClientRect());
  }
}

export const defineFakeWebview = (host?: FakeHost) => {
  const syncs: string[] = [];

  if (host) {
    activeHost = host;
    activeSyncs = syncs;
  }

  if (!customElements.get('electrobun-webview')) {
    customElements.define('electrobun-webview', FakeWebview);
  }

  return { syncs, FakeWebview };
};
