import type { Application } from '~/server/runtime/application';

const isIdle = async (app: Application) => {
  const { tickets, chats = [] } = await app.dashboard();
  const items = [...tickets, ...chats].filter(({ vm }) => !vm);

  if (items.some(({ status }) => status === 'running')) return false;

  const snapshots = await Promise.all(items.map(({ key }) => app.conversations.snapshot(key)));

  return snapshots.every(
    ({ responseActivity, pending, agents = [] }) =>
      !responseActivity && !pending.length && !agents.some(({ status }) => status === 'running'),
  );
};

type Deadline = { ms: number; message: string };

export const demoUntil = async (
  app: Application,
  reached: () => Promise<boolean>,
  deadline?: Deadline,
) => {
  let changed = Promise.withResolvers<void>();
  let expired = false;

  const observation = app.harness.observeCommits({
    advance: () => changed.resolve(),
    end: () => {},
  });

  const timer =
    deadline &&
    setTimeout(() => {
      expired = true;
      changed.resolve();
    }, deadline.ms);

  try {
    while (true) {
      changed = Promise.withResolvers();

      if (await reached()) return;

      if (expired) throw new Error(deadline?.message);

      await changed.promise;
    }
  } finally {
    clearTimeout(timer);
    observation.detach();
  }
};

export const demoIdle = (app: Application) => demoUntil(app, () => isIdle(app));
