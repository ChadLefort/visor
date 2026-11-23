/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import { toastViews } from '@visor/ui/toast';

import { renderSettings } from './settings-page.fixture';
import { fakeSettings } from './settings-server.fixture';
import { settingsDashboard } from './Settings.fixture';

// The Workflow page, which has switches that save at once beside fields the Save bar keeps.
const openWorkflow = async () => {
  const settings = fakeSettings();
  // With Jira set up, so its intake switch shows.
  const dashboard = { ...settingsDashboard, jira: { ...settingsDashboard.jira, panel: true } };
  const page = await renderSettings('/settings/workflow', settings.handleRequest, dashboard);
  const pause = await screen.findByRole<HTMLInputElement>('switch', { name: /Pause automatic/ });

  return { ...page, settings, pause };
};

const status = () => document.querySelector('.settings-save-status')?.textContent;

const keepBotChatsLonger = async ({ user }: Awaited<ReturnType<typeof openWorkflow>>) => {
  const field = document.querySelector<HTMLElement>('[data-setting-id="botChatRetentionDays"]');

  if (!field) throw new Error('Keep bot chats is missing.');

  await user.click(within(field).getByRole('button', { name: /Increase/ }));
};

const toasts = () => Object.values(toastViews.getState());

it('a switch saves only its own setting, and a typed change waiting for Save then saves onto it', async () => {
  const page = await openWorkflow();

  await keepBotChatsLonger(page);
  await waitFor(() => expect(status()).toBe('Unsaved: Keep bot chats (days)'));

  await page.user.click(page.pause);

  await waitFor(() => expect(page.settings.snapshot().revision).toBe(5));
  expect(page.settings.saves).toHaveLength(1);
  expect(page.settings.saves[0]?.revision).toBe(4);
  expect(page.settings.saves[0]?.settings.automaticRunsPaused).toBe(true);
  expect(page.settings.saves[0]?.settings.botChatRetentionDays).toBe(2);

  // The draft moved onto the new revision: it still holds the typed change and isn't stale.
  expect(status()).toBe('Unsaved: Keep bot chats (days)');
  expect(document.body.textContent).not.toContain('Settings changed elsewhere');

  await page.clickText('.settings-save button', 'Save changes');
  await waitFor(() => expect(status()).toStartWith('Saved'));
  expect(page.settings.saves).toHaveLength(2);
  expect(page.settings.saves[1]?.revision).toBe(5);
  expect(page.settings.snapshot().settings.automaticRunsPaused).toBe(true);
  expect(page.settings.snapshot().settings.botChatRetentionDays).toBe(3);
});

it('quick flips show at once and end on the last, one save after another', async () => {
  const page = await openWorkflow();

  page.settings.hold();
  await page.user.click(page.pause);
  await page.user.click(page.pause);
  await page.user.click(page.pause);

  // Every flip shows before any answer, and the saves go one at a time.
  expect(page.pause.checked).toBe(true);
  await waitFor(() => expect(page.settings.waiting()).toBe(1));

  for (const paused of [true, undefined, true]) {
    await waitFor(() => expect(page.settings.waiting()).toBe(1));
    expect(page.settings.saves.at(-1)?.settings.automaticRunsPaused).toBe(paused);
    expect(page.pause.checked).toBe(true);
    page.settings.release();
  }

  await waitFor(() => expect(page.settings.snapshot().revision).toBe(7));
  expect(page.settings.snapshot().settings.automaticRunsPaused).toBe(true);
  expect(page.pause.checked).toBe(true);
  expect(status()).toBeUndefined();
});

it('a refused switch flips back and raises one toast that names it, with nothing on the page', async () => {
  const page = await openWorkflow();

  page.settings.hold();
  await page.user.click(page.pause);
  expect(page.pause.checked).toBe(true);

  await waitFor(() => expect(page.settings.waiting()).toBe(1));
  page.settings.release({ refuse: 'The settings file is read-only.' });

  await waitFor(() => expect(page.pause.checked).toBe(false));
  expect(toasts()).toEqual([
    {
      kind: 'error',
      title: "Couldn't pause automatic runs",
      detail: 'The settings file is read-only.',
    },
  ]);
  expect(document.querySelector('.settings-section-page [role="alert"]')).toBeNull();
  expect(page.settings.snapshot().revision).toBe(4);
});

it("a switch saved after another device's save goes onto that one rather than undoing it", async () => {
  const page = await openWorkflow();

  page.settings.saveElsewhere({ projectChatRetentionDays: 10 });
  await page.user.click(page.pause);

  await waitFor(() => expect(page.settings.snapshot().revision).toBe(6));
  expect(page.settings.saves.map(({ revision }) => revision)).toEqual([4, 5]);
  expect(page.settings.snapshot().settings).toMatchObject({
    automaticRunsPaused: true,
    projectChatRetentionDays: 10,
  });
  expect(toasts()).toEqual([]);
});

it('turning on Jira intake asks first, and turning it off saves at once', async () => {
  const page = await openWorkflow();

  const intake = await screen.findByRole<HTMLInputElement>('switch', {
    name: /Start assigned Jira/,
  });

  await page.user.click(intake);
  await screen.findByRole('alertdialog', { name: 'Start assigned Jira tickets automatically?' });
  expect(page.settings.saves).toEqual([]);
  await page.user.click(screen.getByRole('button', { name: 'Turn on' }));

  await waitFor(() => expect(page.settings.snapshot().settings.jiraEnabled).toBe(true));
  expect(intake.checked).toBe(true);

  await page.user.click(intake);
  await waitFor(() => expect(page.settings.snapshot().settings.jiraEnabled).toBe(false));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(page.settings.saves).toHaveLength(2);
});

const saveButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Save changes' });

const days = () =>
  document.querySelector<HTMLInputElement>('[data-setting-id="botChatRetentionDays"] input');

// Another device's save, which the page hears when it reads its settings again.
const savedElsewhere = async (
  page: Awaited<ReturnType<typeof openWorkflow>>,
  settings: Parameters<Awaited<ReturnType<typeof openWorkflow>>['settings']['saveElsewhere']>[0],
) => {
  page.settings.saveElsewhere(settings);
  await page.queryClient.invalidateQueries({ queryKey: ['settings'] });
};

it('while a clash holds the draft back, switches show what is saved and a flip stays', async () => {
  const page = await openWorkflow();

  await keepBotChatsLonger(page);
  await savedElsewhere(page, { botChatRetentionDays: 9, automaticRunsPaused: true });
  await screen.findByText('Settings changed elsewhere. Your draft is kept.');

  // The switch reads the saved copy; the typed field keeps the draft's edit.
  expect(page.pause.checked).toBe(true);
  expect(days()?.value).toBe('3');

  await page.user.click(page.pause);
  await waitFor(() =>
    expect(page.settings.snapshot().settings.automaticRunsPaused).toBe(undefined),
  );
  await waitFor(() => expect(page.settings.saves).toHaveLength(1));
  expect(page.pause.checked).toBe(false);
  expect(toasts()).toEqual([]);
});

it('a Save refused because of a save elsewhere moves onto it and saves again when they don’t clash', async () => {
  const page = await openWorkflow();

  await keepBotChatsLonger(page);
  // Saved elsewhere, but the page hasn't read it yet, so Save tries the old revision.
  page.settings.saveElsewhere({ projectChatRetentionDays: 10 });
  await page.user.click(saveButton());

  await waitFor(() => expect(page.settings.saves).toHaveLength(1));
  await waitFor(() => expect(saveButton().disabled).toBe(false));
  expect(document.querySelector('.settings-save [role="alert"]')).toBeNull();
  expect(status()).toBe('Unsaved: Keep bot chats (days)');

  await page.user.click(saveButton());
  await waitFor(() => expect(status()).toStartWith('Saved'));
  expect(page.settings.snapshot().settings).toMatchObject({
    botChatRetentionDays: 3,
    projectChatRetentionDays: 10,
  });
});

it('a Save that clashes with a save elsewhere says what is kept and what to do', async () => {
  const page = await openWorkflow();

  await keepBotChatsLonger(page);
  page.settings.saveElsewhere({ botChatRetentionDays: 9 });
  await page.user.click(saveButton());

  const alert = await waitFor(() => {
    const found = document.querySelector('.settings-save [role="alert"]');

    if (!found) throw new Error('No problem shown yet.');

    return found;
  });

  expect(alert.textContent).toContain('Your changes stay on this page');
  expect(alert.textContent).toContain('Discard loads the saved settings');
  expect(saveButton().disabled).toBe(true);
});

it('Discard after a switch moved the draft goes back to the new saved copy', async () => {
  const page = await openWorkflow();

  await keepBotChatsLonger(page);
  await page.user.click(page.pause);
  await waitFor(() => expect(page.settings.snapshot().revision).toBe(5));

  await page.clickText('.settings-save button', 'Discard');

  await waitFor(() => expect(document.querySelector('.settings-save')).toBeNull());
  expect(days()?.value).toBe('2');
  expect(page.pause.checked).toBe(true);
  expect(page.settings.saves).toHaveLength(1);
});

it('Save waits while a switch saves, and a failed Save leaves the switches working', async () => {
  const page = await openWorkflow();

  await keepBotChatsLonger(page);
  page.settings.hold();
  await page.user.click(page.pause);
  await waitFor(() => expect(page.settings.waiting()).toBe(1));
  expect(saveButton().disabled).toBe(true);

  page.settings.release();
  await waitFor(() => expect(saveButton().disabled).toBe(false));

  await page.user.click(saveButton());
  await waitFor(() => expect(page.settings.waiting()).toBe(1));
  expect(page.pause.disabled).toBe(true);
  page.settings.release({ refuse: 'The settings file is read-only.' });

  await waitFor(() =>
    expect(toasts()).toContainEqual(
      expect.objectContaining({
        kind: 'error',
        title: "Couldn't save your settings",
        detail: 'The settings file is read-only.',
      }),
    ),
  );
  expect(page.pause.disabled).toBe(false);
  expect(status()).toBe('Unsaved: Keep bot chats (days)');
});

it('a switch refused as out of date twice gives up with one toast', async () => {
  const page = await openWorkflow();

  page.settings.hold();
  await page.user.click(page.pause);
  await waitFor(() => expect(page.settings.waiting()).toBe(1));
  page.settings.saveElsewhere({ projectChatRetentionDays: 10 });
  page.settings.release();

  // It read the settings again and tried once more, which another save beats too.
  await waitFor(() => expect(page.settings.waiting()).toBe(1));
  page.settings.saveElsewhere({ projectChatRetentionDays: 11 });
  page.settings.release();

  await waitFor(() => expect(page.pause.checked).toBe(false));
  expect(page.settings.saves.map(({ revision }) => revision)).toEqual([4, 5]);
  expect(toasts()).toEqual([
    {
      kind: 'error',
      title: "Couldn't pause automatic runs",
      detail: 'Settings changed elsewhere.',
    },
  ]);
});

it("a config.json that doesn't read is named, with its line, above every section", async () => {
  const settings = fakeSettings(undefined, {
    path: '/fixture/config.json',
    problem: { message: 'Comma expected.', line: 4, column: 3 },
  });

  await renderSettings('/settings/workflow', settings.handleRequest, settingsDashboard);

  expect((await screen.findByRole('alert')).textContent).toContain(
    '/fixture/config.json line 4, column 3: Comma expected.',
  );
});
