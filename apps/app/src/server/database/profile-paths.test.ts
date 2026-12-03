import { expect, it } from 'bun:test';

import { profilePaths } from '~/server/database/profile-paths';
import { generatedImagesDirectory } from '~/server/images/directory';
import { loadConfig } from '~/server/runtime/config.fixture';
import { sandboxRules } from '~/server/sandbox/rules';

it('keeps profile files beside the database and opens only the intended directories', () => {
  const config = { ...loadConfig({}), database: '/fixture/profile/pi.sqlite' };

  expect(profilePaths(config.database).uploads).toBe('/fixture/profile/uploads');
  expect(generatedImagesDirectory(config, 'chat-1')).toBe(
    '/fixture/profile/generated-images/chat-1',
  );
  expect(
    sandboxRules({ profile: '/fixture/profile', home: '/fixture/home', platform: 'linux' }).filter(
      ({ path }) => path.startsWith('/fixture/profile'),
    ),
  ).toEqual([
    { path: '/fixture/profile', access: 'hidden' },
    { path: '/fixture/profile/chats', access: 'open' },
    { path: '/fixture/profile/memory', access: 'read' },
    { path: '/fixture/profile/scripts', access: 'read' },
    { path: '/fixture/profile/scripts/.env', access: 'hidden' },
  ]);
});
