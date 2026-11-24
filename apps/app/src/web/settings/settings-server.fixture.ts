import { type SettingsSnapshot, SettingsUpdateSchema } from '@visor/shared/settings';
import type { SettingsFile } from '@visor/shared/settings-file';
import * as z from 'zod/mini';

import { settingsFixture } from './fixtures.test-utils';

type Answer = { refuse?: string };

/**
 * Settings kept in memory as the backend keeps them: a save from a stale revision is refused as
 * changed elsewhere. `hold` keeps each save waiting until the test releases it.
 */
export const fakeSettings = (
  initial: SettingsSnapshot = settingsFixture,
  settingsFile: SettingsFile = { path: '/fixture/config.json' },
) => {
  let snapshot: SettingsSnapshot = { ...initial, restartRequired: false };
  let held = false;
  const saves: z.infer<typeof SettingsUpdateSchema>[] = [];
  const waiting: ((answer: Answer) => void)[] = [];

  const save = async (request: Request) => {
    const update = z.parse(SettingsUpdateSchema, await request.json());

    saves.push(update);

    const answer: Answer = held ? await new Promise((resolve) => waiting.push(resolve)) : {};

    if (answer.refuse) return Response.json({ error: answer.refuse }, { status: 400 });

    if (update.revision !== snapshot.revision)
      return Response.json(
        { error: 'Settings changed elsewhere.', code: 'settings-conflict' },
        { status: 409 },
      );

    snapshot = { ...snapshot, settings: update.settings, revision: snapshot.revision + 1 };

    return Response.json(snapshot);
  };

  const handleRequest = (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings' && request.method === 'PUT') return save(request);

    if (pathname === '/api/settings') return Response.json(snapshot);

    if (pathname === '/api/settings/file') return Response.json(settingsFile);

    return undefined;
  };

  return {
    handleRequest,
    saves,
    snapshot: () => snapshot,
    /** Another device's save, which moves the revision under the page. */
    saveElsewhere: (settings: Partial<SettingsSnapshot['settings']>) => {
      snapshot = {
        ...snapshot,
        settings: { ...snapshot.settings, ...settings },
        revision: snapshot.revision + 1,
      };
    },
    hold: () => {
      held = true;
    },
    waiting: () => waiting.length,
    release: (answer: Answer = {}) => waiting.shift()?.(answer),
  };
};
