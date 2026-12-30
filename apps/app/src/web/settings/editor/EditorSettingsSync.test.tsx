/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, waitFor } from '@testing-library/react';
import { editorSettings } from '@visor/editor/settings/store';
import { AUTH_ENDPOINTS } from '@visor/shared/auth/auth';
import { DEFAULT_EDITOR_SETTINGS } from '@visor/shared/code/editor-settings';
import type { EditorSettings } from '@visor/shared/code/editor-settings';
import type { SettingsSnapshot, SettingsUpdate } from '@visor/shared/settings/settings';
import { testQueryClient } from '@visor/testing/render.fixture';

import { SESSION_KEY } from '~/web/data/query-keys';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { EditorSettingsSync } from './EditorSettingsSync';

type SyncOptions = { authenticated?: boolean; editor?: Partial<EditorSettings> };

const renderSync = async ({ authenticated = true, editor }: SyncOptions = {}) => {
  const queryClient = testQueryClient();
  const session = { authenticated, requiresAuth: true };
  const requests: string[] = [];
  const saved: SettingsUpdate[] = [];

  let current: SettingsSnapshot = {
    ...settingsFixture,
    settings: { ...settingsFixture.settings, editor: { ...DEFAULT_EDITOR_SETTINGS, ...editor } },
  };

  queryClient.setQueryData(SESSION_KEY, session);

  await renderWebComponent(<EditorSettingsSync />, {
    queryClient,
    handleRequest: async (request) => {
      const { pathname } = new URL(request.url);

      requests.push(pathname);

      if (pathname === AUTH_ENDPOINTS.session) return Response.json(session);

      if (pathname !== '/api/settings') return undefined;

      if (request.method === 'PUT') {
        const body = (await request.json()) as SettingsUpdate;

        saved.push(body);
        current = { ...current, revision: current.revision + 1, settings: body.settings };
      }

      return Response.json(current);
    },
  });

  return { queryClient, requests, saved, snapshot: current };
};

it('applies editor settings from the server while keeping device-local languages', async () => {
  editorSettings.setState({ ...DEFAULT_EDITOR_SETTINGS, languagesSeen: ['swift'] });

  const { queryClient, snapshot } = await renderSync({
    editor: { wordWrap: true, autosave: 'delay' },
  });

  await waitFor(() => {
    expect(editorSettings.getState().wordWrap).toBe(true);
    expect(editorSettings.getState().autosave).toBe('delay');
  });

  expect(editorSettings.getState().languagesSeen).toEqual(['swift']);

  act(() => {
    queryClient.setQueryData(SETTINGS_KEY, {
      ...snapshot,
      revision: snapshot.revision + 1,
      settings: {
        ...snapshot.settings,
        editor: { ...DEFAULT_EDITOR_SETTINGS, wordWrap: false, inApp: true },
      },
    });
  });

  await waitFor(() => {
    expect(editorSettings.getState().wordWrap).toBe(false);
    expect(editorSettings.getState().inApp).toBe(true);
  });
});

it('saves local shared editor changes to the server and ignores device-local languagesSeen', async () => {
  const { queryClient, saved } = await renderSync();

  await waitFor(() => {
    expect(queryClient.getQueryData(SETTINGS_KEY)).toBeDefined();
  });

  act(() => {
    editorSettings.setState({ languagesSeen: ['typescript'] });
  });

  act(() => {
    editorSettings.setState({ relativeNumbers: true });
  });

  await waitFor(() => {
    expect(saved).toHaveLength(1);
  });

  expect(saved[0]?.settings.editor?.relativeNumbers).toBe(true);
  expect(saved[0]?.settings.editor).not.toHaveProperty('languagesSeen');
  await waitFor(() => expect(queryClient.isMutating() + queryClient.isFetching()).toBe(0));
});

it('does not read or write settings when signed out behind auth', async () => {
  const { requests } = await renderSync({ authenticated: false });

  await waitFor(() => {
    expect(requests).toContain(AUTH_ENDPOINTS.session);
  });

  act(() => {
    editorSettings.setState({ wordWrap: true });
  });

  expect(requests).not.toContain('/api/settings');
});
