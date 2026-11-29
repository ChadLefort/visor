import type { Application } from '~/server/runtime/application';

const isIdle = async (app: Application) => {
  const { tickets, chats = [] } = await app.dashboard();
  const items = [...tickets, ...chats];

  if (items.some(({ status }) => status === 'running')) return false;

  const snapshots = await Promise.all(items.map(({ key }) => app.conversations.snapshot(key)));

  return snapshots.every(
    ({ responseActivity, pending, agents = [] }) =>
      !responseActivity && !pending.length && !agents.some(({ status }) => status === 'running'),
  );
};

export const demoIdle = (app: Application) =>
  new Promise<void>((resolve, reject) => {
    let checking = false;
    let again = false;

    const check = async () => {
      if (checking) {
        again = true;

        return;
      }

      checking = true;

      try {
        do {
          again = false;

          if (await isIdle(app)) {
            observation.detach();
            resolve();

            return;
          }
        } while (again);
      } catch (error) {
        observation.detach();
        reject(error);
      } finally {
        checking = false;
      }
    };

    // Watching before the first look, so a commit during it is looked at again.
    const observation = app.harness.observeCommits({ advance: () => void check(), end: () => {} });

    void check();
  });
