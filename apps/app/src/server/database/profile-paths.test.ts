import { expect, it } from 'bun:test';

import { profilePaths } from '~/server/database/profile-paths';
import { generatedImagesDirectory } from '~/server/images/directory';
import { loadConfig } from '~/server/runtime/config.fixture';

it('keeps profile files beside the database', () => {
  const config = { ...loadConfig({}), database: '/fixture/profile/pi.sqlite' };

  expect(profilePaths(config.database).uploads).toBe('/fixture/profile/uploads');
  expect(generatedImagesDirectory(config, 'chat-1')).toBe(
    '/fixture/profile/generated-images/chat-1',
  );
});
