import type { Page } from '@playwright/test';

export type ViewPages = Record<string, string>;

const html = (scripts: string[]) =>
  `<!doctype html><html><head>${scripts.map((script) => `<script>${script}</script>`).join('')}</head><body></body></html>`;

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
  await fixture.exposeBinding('visorRun', (_source, view: number, js: string) => {
    const page = views.get(view);

    return page && inView(view, page, (shown) => shown.evaluate(js));
  });
};
