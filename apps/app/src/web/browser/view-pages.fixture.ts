import type { Page } from '@playwright/test';

/**
 * The pages a view can load, by path: each runs its script once its view's preload has run. A
 * `sandbox` search parameter serves one sandboxed.
 */
export type ViewPages = Record<string, string>;

const html = (scripts: string[]) =>
  `<!doctype html><html><head>${scripts.map((script) => `<script>${script}</script>`).join('')}</head><body></body></html>`;

/**
 * Stands in for Electrobun's native side under the views fixture. Each view's page is a page of its
 * own in the test's context, started with the view's preload as Electrobun's filter starts a main
 * frame, never a subframe. Its host bridge reaches the fixture's pane, and the pane's scripts run
 * in it in the order the pane sent them. Call it before opening the fixture.
 */
export const bridgeViews = async (fixture: Page, pages: ViewPages) => {
  const context = fixture.context();
  const views = new Map<number, Promise<Page>>();
  const queues = new Map<number, Promise<unknown>>();

  const open = async (view: number, preload: string) => {
    const page = await context.newPage();

    await page.route(
      (url) => url.pathname in pages,
      (route) => {
        const request = route.request();
        const script = pages[new URL(request.url()).pathname] ?? '';
        const main = request.frame() === page.mainFrame();

        // `?sandbox` serves the page sandboxed, with an opaque origin, as a site can for uploads.
        const sandbox = new URL(request.url()).searchParams.has('sandbox');

        return route.fulfill({
          contentType: 'text/html',
          headers: sandbox ? { 'content-security-policy': 'sandbox allow-scripts' } : {},
          body: html(main ? [preload, script] : [script]),
        });
      },
    );
    await page.exposeBinding('__electrobunSendToHost', ({ frame }, message: unknown) => {
      if (frame !== page.mainFrame()) return;

      void fixture.evaluate(([id, sent]) => window.browserViews.receive(id, sent), [
        view,
        message,
      ] as const);
    });

    return page;
  };

  // A script for a page that has gone, as one sent to a closing popup, is lost, as in a view.
  const inView = (view: number, page: Promise<Page>, step: (shown: Page) => Promise<unknown>) => {
    const next = (queues.get(view) ?? Promise.resolve())
      .then(async () => step(await page))
      .catch(() => undefined);

    queues.set(view, next);

    return next;
  };

  await fixture.exposeBinding(
    'visorLoad',
    (_source, view: number, url: string, preload: string) => {
      const page = views.get(view) ?? open(view, preload);

      views.set(view, page);

      return inView(view, page, (shown) => shown.goto(url));
    },
  );
  // A view whose page never loaded has nothing to run a script in.
  await fixture.exposeBinding('visorRun', (_source, view: number, js: string) => {
    const page = views.get(view);

    return page && inView(view, page, (shown) => shown.evaluate(js));
  });
};
