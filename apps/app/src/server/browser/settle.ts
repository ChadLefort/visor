import { CommandFailed, evaluate } from './cdp';
import type { Cdp } from './cdp';
import { agreesToLeave, answerDialogs } from './dialogs';

const LOADS = new Set(['Document', 'Script', 'XHR', 'Fetch']);

export type Loading = { running: Set<unknown>; started: number; endedAt: number };

export const watchLoading = async (cdp: Cdp): Promise<Loading> => {
  const loading: Loading = { running: new Set(), started: 0, endedAt: 0 };

  const finished = ({ requestId }: Record<string, unknown>) => {
    if (loading.running.delete(requestId)) loading.endedAt = performance.now();
  };

  cdp.on('Network.requestWillBeSent', ({ requestId, type }) => {
    if (typeof type !== 'string' || !LOADS.has(type)) return;

    loading.running.add(requestId);
    loading.started += 1;
  });
  cdp.on('Network.loadingFinished', finished);
  cdp.on('Network.loadingFailed', finished);
  await cdp.send('Network.enable');

  return loading;
};

const OPEN_MS = 5000;

// oxlint-disable-next-line visor/comments -- Chrome repeats the lifecycle events a document already had once they are switched on
export const loadedBefore = async (cdp: Cdp, loaderId: string) => {
  const idle = Promise.withResolvers<void>();
  const timer = setTimeout(idle.resolve, OPEN_MS);

  cdp.on('Page.lifecycleEvent', (event) => {
    if (event.name === 'networkIdle' && event.loaderId === loaderId) idle.resolve();
  });
  await answerDialogs(cdp, agreesToLeave);
  await cdp.send('Page.setLifecycleEventsEnabled', { enabled: true });
  await idle.promise;
  clearTimeout(timer);
};

type World = () => Promise<number>;

// oxlint-disable-next-line visor/comments -- what Chrome does with a question the page can no longer answer
// A navigation takes the document away mid-question, which leaves it unanswered.
const ask = async (cdp: Cdp, world: World, expression: string) => {
  try {
    return await evaluate(cdp.send, {
      expression,
      contextId: await world(),
      awaitPromise: true,
      returnByValue: true,
    });
  } catch (error) {
    if (!(error instanceof CommandFailed)) throw error;

    return undefined;
  }
};

const LOOK_MS = 10;

const until = async (done: () => boolean, deadline: number) => {
  while (!done() && performance.now() < deadline) await Bun.sleep(LOOK_MS);
};

export const WATCH_PAGE = `(() => {
  globalThis.visorSeen?.watch.disconnect();
  const seen = { count: 0, at: performance.now() };
  seen.watch = new MutationObserver(() => { seen.count += 1; seen.at = performance.now(); });
  seen.watch.observe(document, { attributes: true, characterData: true, childList: true, subtree: true });
  globalThis.visorSeen = seen;
})()`;

// oxlint-disable-next-line visor/comments -- what a new document loses
/** Goes on counting from the last step, and starts over only in a document that step opened. */
export const KEEP_WATCHING = `globalThis.visorSeen ? undefined : ${WATCH_PAGE}`;

// oxlint-disable-next-line visor/comments -- Chrome draws no frames for a page nobody sees
// A hidden page draws no frames, so the timer answers for it.
const FRAME = `new Promise((resolve) => {
  const seen = () => resolve(globalThis.visorSeen ? globalThis.visorSeen.count > 0 : true);
  const timer = setTimeout(seen, 100);
  requestAnimationFrame(() => setTimeout(() => { clearTimeout(timer); seen(); }, 0));
})`;

const STEP_MS = 3000;

export const stepDone = async (cdp: Cdp, world: World, loading: Loading) => {
  const deadline = performance.now() + STEP_MS;
  let changed = await ask(cdp, world, FRAME);

  while (loading.running.size && performance.now() < deadline) {
    await until(() => !loading.running.size, deadline);
    changed = await ask(cdp, world, FRAME);
  }

  return changed !== false;
};

export type Acted = { at: number; changed: boolean; reacts: boolean };

const FIRST_SIGN_MS = 400;
const QUIET_MS = 200;
const READ_MS = 1000;

const signs = (ms: number) => `new Promise((resolve) => {
  const end = performance.now() + ${ms};
  const look = () => {
    if (globalThis.visorSeen?.count || performance.now() >= end) return resolve(true);
    setTimeout(look, ${LOOK_MS});
  };
  look();
})`;

export const firstSign = async (
  cdp: Cdp,
  world: World,
  loading: Loading,
  acted: Acted | undefined,
) => {
  const left = acted && !acted.changed ? FIRST_SIGN_MS - (performance.now() - acted.at) : 0;

  if (left <= 0) return false;

  const before = loading.started;
  const deadline = performance.now() + left;

  await Promise.race([
    ask(cdp, world, signs(left)),
    until(() => loading.started > before, deadline),
  ]);

  return performance.now() < deadline;
};

// oxlint-disable-next-line visor/comments -- what keeps a page from being readable yet
/** Quiet since the last change and the last request, with no transition still moving things. */
const quiet = (sinceRequest: number, ms: number) => `new Promise((resolve) => {
  const started = performance.now();
  const end = started + ${ms};
  const moving = () => document.getAnimations().some((animation) =>
    animation.playState === 'running' &&
    Number.isFinite(animation.effect?.getComputedTiming().endTime));
  const look = () => {
    const now = performance.now();
    const changed = now - (globalThis.visorSeen?.at ?? started);
    const asked = now - started + ${sinceRequest};
    const ready = document.readyState !== 'loading';
    if (now >= end || (ready && Math.min(changed, asked) >= ${QUIET_MS} && !moving())) return resolve(true);
    setTimeout(look, ${LOOK_MS});
  };
  look();
})`;

export const readable = async (
  cdp: Cdp,
  world: World,
  loading: Loading,
  acted: Acted | undefined,
) => {
  if (!acted || performance.now() - acted.at > READ_MS) return;

  const signed = await firstSign(cdp, world, loading, acted);

  if (!acted.changed && !signed) return;

  const deadline = performance.now() + STEP_MS;
  const readBy = performance.now() + READ_MS;

  for (;;) {
    await until(() => !loading.running.size, deadline);

    const { started } = loading;
    const left = Math.max(QUIET_MS, readBy - performance.now());

    await ask(cdp, world, quiet(Math.round(performance.now() - loading.endedAt), left));

    if (loading.started === started || performance.now() >= readBy) return;
  }
};
