/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { CronEditor } from './CronEditor';
import { cronModelFixture } from './CronEditorModel.fixture';

const openEditor = async (missing: boolean) => {
  const { cron, data, client } = cronModelFixture(missing);

  const view = await renderWebComponent(<CronEditor cron={cron} onClose={() => undefined} />, {
    dashboard: data,
    queryClient: client,
    handleRequest: (request) =>
      new URL(request.url).pathname.startsWith('/api/')
        ? Response.json({ error: 'No live services in this fixture' }, { status: 404 })
        : undefined,
  });

  const notice = () => document.querySelector('.voice-model .model-unavailable');

  const trigger = () => {
    const button = document.querySelector<HTMLElement>('.voice-model .settings-model-trigger');

    if (!button) throw new Error('The model trigger is missing.');

    return button;
  };

  await waitFor(() => expect(notice()).not.toBeNull());

  return { ...view, notice, trigger };
};

it("a refused model reads Unavailable with OpenAI's reason, and clearing it uses the default model", async () => {
  const { user, notice, trigger } = await openEditor(false);

  expect(trigger().getAttribute('aria-label')).toBe(
    'Default model: GPT-6 Luna, unavailable: OpenAI refused it (subscription)',
  );
  expect(trigger().textContent).toContain('Unavailable');
  expect(notice()?.textContent).toContain(
    'GPT-6 Luna is unavailable: OpenAI refused it (subscription). Pick another model.',
  );
  expect(screen.getByRole('button', { name: 'Try it again' })).toBeTruthy();

  await user.click(trigger());

  const useDefault = await screen.findByRole('button', { name: 'Use default model' });

  const alert = document.querySelector('.model-picker-alert');

  expect(alert?.querySelector('strong')?.textContent).toBe('GPT-6 Luna is unavailable');
  expect(alert?.querySelector('p')?.textContent).toBe('OpenAI refused it (subscription).');
  expect(within(alert as HTMLElement).getByRole('button', { name: 'Try it again' })).toBeTruthy();
  await user.click(useDefault);
  await waitFor(() => expect(notice()).toBeNull());
  expect(trigger().textContent?.trim()).toBe('Use default model');
});

it("a model whose provider isn't signed in reads Unavailable, with nothing to retry", async () => {
  const { notice } = await openEditor(true);

  expect(notice()?.textContent).toContain(
    "gemini-3.1-pro is unavailable: google isn't signed in here, or no longer offers it.",
  );
  expect(screen.queryByRole('button', { name: 'Try it again' })).toBeNull();
});
