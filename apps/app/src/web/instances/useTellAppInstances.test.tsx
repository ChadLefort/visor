/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { waitFor } from '@testing-library/react';
import { testQueryClient } from '@visor/testing/render.fixture';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { useTellAppInstances } from './useTellAppInstances';

const Tell = () => {
  useTellAppInstances();

  return null;
};

test('the app looks again when an instance joins or this one is renamed', async () => {
  const asked: (string | undefined)[] = [];
  const queryClient = testQueryClient();

  const save = (settings: Partial<typeof settingsFixture.settings>) =>
    queryClient.setQueryData<typeof settingsFixture>(SETTINGS_KEY, (saved = settingsFixture) => ({
      ...saved,
      settings: { ...saved.settings, ...settings },
    }));

  queryClient.setQueryDefaults(SETTINGS_KEY, { staleTime: Infinity });
  save({ instanceName: 'Laptop' });

  await renderWebComponent(<Tell />, {
    queryClient,
    desktop: fakeDesktopBridge({
      instancesSaved: () =>
        asked.push(
          queryClient.getQueryData<typeof settingsFixture>(SETTINGS_KEY)?.settings.instanceName,
        ),
    }),
  });
  expect(asked).toEqual(['Laptop']);

  save({ instances: [{ name: 'Tower', url: 'https://tower.example.com' }] });
  await waitFor(() => expect(asked).toEqual(['Laptop', 'Laptop']));

  save({ instanceName: 'Studio' });
  await waitFor(() => expect(asked).toEqual(['Laptop', 'Laptop', 'Studio']));
});
