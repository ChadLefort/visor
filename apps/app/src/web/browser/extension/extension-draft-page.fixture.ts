import { expect, fakeBackend, test as base } from '@visor/testing/browser/browser.fixture';

import { extensionDraftBackend } from './ExtensionDraftBackend.fixture';

type DraftOptions = { desktop?: boolean; signedOut?: boolean };

export type ExtensionDraft = ReturnType<typeof extensionDraftBackend>;

export const test = base.extend<{
  openExtensionDraft: (options?: DraftOptions) => Promise<ExtensionDraft>;
}>({
  openExtensionDraft: async ({ page, openFixture, baseURL }, use) => {
    const opened: ExtensionDraft[] = [];

    await use(async ({ desktop = true, signedOut = false } = {}) => {
      if (!baseURL) throw new Error('The fixture server has no address.');

      const backend = extensionDraftBackend(new URL(baseURL).origin, {
        until: (check) => expect.poll(check).toBe(true),
        changed: () =>
          void page.evaluate('window.extensionDraft?.pairingsChanged()').catch(() => {}),
      });

      opened.push(backend);
      await fakeBackend(page, (request) =>
        new URL(request.url).pathname.startsWith('/api/browser-extension/')
          ? backend.handle(request)
          : undefined,
      );

      const search = new URLSearchParams();

      if (!desktop) search.set('desktop', 'false');

      if (signedOut) search.set('signedOut', '');

      await openFixture(new URL('./ExtensionDraft.fixture.tsx', import.meta.url), {
        search: search.size > 0 ? `?${search}` : '',
      });
      await expect(
        page.locator(signedOut ? '[data-signin]' : '.composer .cm-content'),
      ).toBeAttached();

      return backend;
    });

    for (const backend of opened) backend.close();
  },
});

export { expect };
