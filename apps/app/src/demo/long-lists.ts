import { setArchived } from '~/server/archive/archive';
import { parseNewChat } from '~/server/chats/actions';
import type { Application } from '~/server/runtime/application';

import { demoIdle } from './idle';

export const LONG_LIST_ROWS = 200;

const chambers = Array.from({ length: LONG_LIST_ROWS }, (_, index) => index + 1);

export const seedLongLists = async (app: Application) => {
  const keys: string[] = [];

  for (const chamber of chambers) {
    const { key } = await app.chats.createChat(
      parseNewChat({ content: `Check the lights in test chamber ${chamber}.`, mode: 'folder' }),
    );

    keys.push(key);
  }

  await demoIdle(app);

  for (const key of keys) await setArchived(app.context, { key, archived: true });

  for (const chamber of chambers) {
    await app.todos.createTodo({ title: `Restock test chamber ${chamber}`, notes: '' });
  }
};
