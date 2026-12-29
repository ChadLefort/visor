import type { StorageView } from '@visor/shared/profile/storage';

const MB = 1024 ** 2;

const removal = (label: string, title: string) => ({
  label,
  title,
  body: 'It says why.',
  keys: ['chat-a', 'chat-b'],
});

export const storage: StorageView = {
  used: 500 * MB,
  spare: 0,
  diskFree: 2048 * MB,
  parts: [
    {
      id: 'archived',
      name: 'Archived chats',
      about: '2 chats',
      bytes: 200 * MB,
      remove: removal('Remove archived', 'Remove 2 archived chats?'),
    },
    {
      id: 'screenshots',
      name: 'Screenshots',
      about: 'Pictures',
      bytes: 100 * MB,
      remove: removal('Remove screenshots', 'Remove screenshots from open chats?'),
    },
    { id: 'messages', name: 'Messages', about: 'Words', bytes: 150 * MB },
    { id: 'rest', name: 'Everything else', about: 'Records', bytes: 50 * MB },
  ],
  largest: [
    {
      key: 'chat-heron',
      title: 'Record the launch clips for the new settings and post them everywhere',
      updatedAt: '2026-12-18T10:00:00.000Z',
      bytes: 129 * MB,
      screenshots: 43 * MB,
    },
  ],
  files: [{ id: 'logs', name: 'Logs', about: 'What Visor did', bytes: 16 * MB }],
};
