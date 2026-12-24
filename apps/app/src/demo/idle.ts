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

export const demoUntil = (app: Application, reached: () => Promise<boolean>, deadline?: Deadline) =>
  new Promise<void>((resolve, reject) => {
    let checking = false;
    let again = false;
    let settled = false;

    const settle = (outcome: () => void) => {
      if (settled) return;

      settled = true;
      clearTimeout(timer);
      observation.detach();
      outcome();
    };

    const check = async () => {
      if (checking) {
        again = true;

        return;
      }

      checking = true;

      try {
        do {
          again = false;

          if (await reached()) {
            settle(resolve);

            return;
          }
        } while (again && !settled);
      } catch (error) {
        settle(() => reject(error));
      } finally {
        checking = false;
      }
    };

    // Watching before the first look, so a commit during it is looked at again.
    const observation = app.harness.observeCommits({ advance: () => void check(), end: () => {} });

    const timer =
      deadline && setTimeout(() => settle(() => reject(new Error(deadline.message))), deadline.ms);

    void check();
  });

export const demoIdle = (app: Application) => demoUntil(app, () => isIdle(app));
