import { CommandFailed, evaluate } from './cdp';
import type { Cdp } from './cdp';

const SETTLE_MS = 5000;

export const NOTICE_CHANGES = `const click = { changed: false };
    globalThis.visorClick = click;
    new MutationObserver((_, watch) => { click.changed = true; watch.disconnect(); })
      .observe(document, { attributes: true, characterData: true, childList: true, subtree: true });`;

// oxlint-disable-next-line visor/comments -- menus and dialogs often open late, and a page with a ticking clock never stops changing
const WATCH = `new Promise((resolve) => {
  if (document.readyState === 'loading') return setTimeout(() => resolve('loading'), 100);
  const click = globalThis.visorClick;
  const started = performance.now();
  let changed = started;
  let from = started;
  const watch = new MutationObserver(() => { changed = performance.now(); });
  watch.observe(document, { childList: true, subtree: true });
  const look = () => {
    const now = performance.now();
    const waiting = click !== undefined && !click.changed && now - started < 1000;
    if (waiting) from = now;
    if (waiting || (now - changed < 200 && now - from < 700)) return setTimeout(look, 50);
    watch.disconnect();
    delete globalThis.visorClick;
    resolve(click === undefined || click.changed ? 'changed' : 'unchanged');
  };
  setTimeout(look, 200);
})`;

const LOADS = new Set(['Document', 'Script', 'XHR', 'Fetch']);

export const watchLoading = async (cdp: Cdp) => {
  const loading = new Set<unknown>();
  const finished = ({ requestId }: Record<string, unknown>) => loading.delete(requestId);

  cdp.on('Network.requestWillBeSent', ({ requestId, type }) => {
    if (typeof type === 'string' && LOADS.has(type)) loading.add(requestId);
  });
  cdp.on('Network.loadingFinished', finished);
  cdp.on('Network.loadingFailed', finished);
  await cdp.send('Network.enable');

  return loading;
};

// oxlint-disable-next-line visor/comments -- Chrome repeats the lifecycle events a document already had once they are switched on
export const loadedBefore = async (cdp: Cdp, loaderId: string) => {
  const idle = Promise.withResolvers<void>();
  const timer = setTimeout(idle.resolve, SETTLE_MS);

  cdp.on('Page.lifecycleEvent', (event) => {
    if (event.name === 'networkIdle' && event.loaderId === loaderId) idle.resolve();
  });
  await cdp.send('Page.enable');
  await cdp.send('Page.setLifecycleEventsEnabled', { enabled: true });
  await idle.promise;
  clearTimeout(timer);
};

export const settled = async (
  cdp: Cdp,
  world: () => Promise<number>,
  loading: ReadonlySet<unknown>,
) => {
  const deadline = Date.now() + SETTLE_MS;

  while (Date.now() < deadline) {
    const idle = loading.size === 0;

    try {
      const answer = await evaluate(cdp.send, {
        expression: WATCH,
        contextId: await world(),
        awaitPromise: true,
        returnByValue: true,
      });

      if (idle && loading.size === 0 && answer !== 'loading') return answer !== 'unchanged';
    } catch (error) {
      if (!(error instanceof CommandFailed)) return true;

      // oxlint-disable-next-line visor/comments -- a navigation takes the document away mid-question
      await Bun.sleep(100);
    }
  }

  return true;
};
