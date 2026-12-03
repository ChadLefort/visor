import type { Page } from '@playwright/test';
import { fakeBackend } from '@visor/testing/browser/browser.fixture';

const worker = Bun.build({
  entrypoints: [
    new URL('../../../../../packages/editor/src/file-editor/file-syntax.worker.ts', import.meta.url)
      .pathname,
  ],
  target: 'browser',
});

/**
 * Serves the syntax worker a page asks for beside its script, which only Vite would have built, so
 * code fields and the shell composer color what's typed.
 */
export const serveSyntaxWorker = async (page: Page) => {
  const built = await worker;
  const script = built.outputs.find((output) => output.path.endsWith('.js'));

  if (!built.success || !script) throw new Error('Could not build syntax worker.');

  const source = await script.text();

  await fakeBackend(
    page,
    () => new Response(source, { headers: { 'Content-Type': 'text/javascript' } }),
    '**/file-syntax.worker.ts',
  );
};
