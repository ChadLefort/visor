/** @vitest-environment happy-dom */
import { afterEach, expect, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import { OpenInEditor } from '@visor/editor/open-in/OpenInEditor';
import { renderComponent } from '@visor/testing/render.fixture';
import { toastViews } from '@visor/ui/toast';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import { settingsFixture } from '../fixtures.test-utils';
import { useSettingsEditor } from '../useSettingsEditor';
import { EditorSettings } from './EditorSettings';

type State = { dirty: boolean; saved: boolean; error?: string; editor: string; calls: string[] };

afterEach(() => {
  Reflect.deleteProperty(window, 'visorEditor');
});

// The desktop editor bridge, whose save only works inside the submit's own user gesture, beside
// Settings' editor draft and an instance setting that saves through the backend.
const fixture = () => {
  const requests: string[] = [];
  let failInstance = false;
  let gesture = false;
  let fail = false;
  const calls: string[] = [];

  window.visorEditor = {
    home: location.origin,
    origins: ['https://remote.example'],
    preferences: async () => ({ editor: 'system', hosts: [] }),
    installed: async () => ['system', 'zed'],
    save: async (value) => {
      calls.push('native');

      if (!gesture) throw new Error('User gesture expired');

      if (fail) throw new Error('Editor save failed');

      return value;
    },
    open: async () => {
      throw new Error('Unexpected editor launch');
    },
  };

  const Fixture = () => {
    const editor = useSettingsEditor({ ...settingsFixture, restartRequired: false });

    return (
      <form
        onSubmit={(event) => {
          gesture = true;
          void editor.submit(event);
          gesture = false;
        }}
      >
        <EditorSettings editor={editor.local} saving={editor.saving} />
        <OpenInEditor folder="/fixture/project" />
        <button
          type="button"
          id="instance"
          onClick={() => editor.change({ instanceName: 'Changed' })}
        >
          Change instance
        </button>
        <button
          type="button"
          id="fail"
          onClick={() => {
            fail = !fail;
          }}
        >
          Toggle failure
        </button>
        <button type="button" id="discard" onClick={editor.cancel}>
          Discard
        </button>
        <button type="submit" id="save" disabled={!editor.dirty || editor.saving}>
          Save changes
        </button>
        <output id="state">
          {JSON.stringify({
            dirty: editor.dirty,
            saving: editor.saving,
            saved: editor.saved,
            error: editor.error,
            editor: editor.local.value?.editor,
            calls,
          })}
        </output>
      </form>
    );
  };

  const view = renderComponent(<Fixture />, {
    wrapper: PreferencesProvider,
    queryClient: new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    }),
    handleRequest: async (request) => {
      if (!new URL(request.url).pathname.startsWith('/api/')) return;

      requests.push(request.method);

      const body = (await request.json()) as { settings: typeof settingsFixture.settings };

      if (failInstance) return Response.json({ error: 'Instance save failed' }, { status: 500 });

      return Response.json({ ...settingsFixture, revision: 5, settings: body.settings });
    },
  });

  const element = <T extends Element>(selector: string) => {
    const found = document.querySelector<T>(selector);

    if (!found) throw new Error(`Nothing matches ${selector}.`);

    return found;
  };

  const click = (selector: string) => view.user.click(element(selector));
  const save = () => element<HTMLButtonElement>('#save');
  const state = () => JSON.parse(element('#state').textContent ?? '') as State;

  return {
    ...view,
    click,
    save,
    state,
    requests,
    rejectInstance: (reject: boolean) => {
      failInstance = reject;
    },
  };
};

const zed = () => document.querySelector('input[value=zed]');

// A save that fails says so in a toast, with the reason, and leaves nothing on the page.
const saveFailed = (reason: string) =>
  waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({
        kind: 'error',
        title: "Couldn't save your settings",
        detail: expect.stringContaining(reason),
      }),
    ),
  );

test('editor changes share save, discard and failure state without losing native activation', async () => {
  const { click, save, state, requests } = fixture();

  await waitFor(() => expect(zed()).not.toBeNull());
  expect(document.querySelector('input[value=vscode]')).toBeNull();
  await click('input[value=zed]');
  await waitFor(() => expect(save().disabled).toBe(false));
  await click('#discard');
  await waitFor(() => expect(save().disabled).toBe(true));
  expect(state().editor).toBe('system');
  await click('input[value=zed]');
  await click('#fail');
  expect(document.body.textContent).not.toContain('Open in Zed');
  await click('#save');
  await saveFailed('Editor save failed');
  expect(state().error).toBeFalsy();
  expect(state().dirty).toBe(true);
  expect(requests).toEqual([]);
  await click('#fail');
  await click('#save');
  await waitFor(() => expect(state().saved).toBe(true));
  expect(state()).toMatchObject({ dirty: false, saved: true, editor: 'zed' });

  await screen.findByRole('button', { name: /Open in Zed/ });
  expect(requests).toEqual([]);
});

test('a failed instance save retains its draft without resaving successful computer-local preferences', async () => {
  const { click, state, requests, rejectInstance } = fixture();

  await waitFor(() => expect(zed()).not.toBeNull());
  rejectInstance(true);
  await click('input[value=zed]');
  await click('#instance');
  await click('#save');
  await saveFailed('Instance save failed');
  expect(state()).toMatchObject({ dirty: true, saved: false, editor: 'zed', calls: ['native'] });
  rejectInstance(false);
  await click('#save');
  await waitFor(() => expect(state().saved).toBe(true));
  expect(requests).toEqual(['PUT', 'PUT']);
  expect(state()).toMatchObject({ dirty: false, saved: true, calls: ['native'] });
});
