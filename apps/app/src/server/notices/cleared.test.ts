import { afterEach, expect, test } from 'bun:test';

import { taskNotices } from '@visor/shared/notifications/notices';
import { eventually } from '@visor/testing/eventually.fixture';

import { clearNotices } from '~/server/notices/cleared';
import { openTemporaryApplication } from '~/server/runtime/temporary-application.fixture';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openApp = async () => {
  const { app, close } = await openTemporaryApplication();

  cleanup.push(close);

  return app;
};

const waitingNotice = (app: Awaited<ReturnType<typeof openApp>>) =>
  eventually(async () => taskNotices(await app.dashboard())[0], {
    interval: 50,
    message: 'The ticket never needed the owner.',
  });

test('a cleared notice leaves the dashboard, and only notices that exist stay cleared', async () => {
  const app = await openApp();

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'A ticket', description: '' });

  const notice = await waitingNotice(app);

  expect(await clearNotices(app.notices, { ids: [notice.id, 'PROJ-9:completed'] })).toEqual([
    notice.id,
  ]);
  expect(taskNotices(await app.dashboard())).toEqual([]);
  expect(await clearNotices(app.notices, { ids: [notice.id] })).toEqual([notice.id]);
});
