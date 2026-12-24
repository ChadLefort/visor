import { markCompletionViewed } from '~/server/notices/cleared';
import type { Application } from '~/server/runtime/application';

import { DEMO_REPO } from '../github';

const FAILED_RUN = 9001;

export const pushToFailingPull = async (app: Application) => {
  await app.panels.github.rerunRun(DEMO_REPO, FAILED_RUN, { mode: 'failed' });
  app.needs.forget('pulls');
};

export const readFinishedAnswers = async (app: Application) => {
  const { tickets, chats = [] } = await app.dashboard();

  for (const { key, vm, unseenCompletion, completion } of [...tickets, ...chats]) {
    if (!vm && unseenCompletion && completion) {
      await markCompletionViewed(app.context, { key, completion: completion.id });
    }
  }
};
