/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';

import { DashboardSearchSchema } from '~/web/router/search';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { seedToolBatch, ToolBatchFixture } from './ToolBatch.fixture';

const batch = () => {
  const found = [...document.querySelectorAll<HTMLElement>('.tool-batch')].find((item) =>
    item.querySelector('.tool-batch-toggle'),
  );

  if (!found) throw new Error('The batch of tool calls is missing.');

  return found;
};

const toggle = () => {
  const found = batch().querySelector<HTMLElement>('.tool-batch-toggle');

  if (!found) throw new Error('The batch has no toggle.');

  return found;
};

// The rows a person sees: activity.css hides a folded batch's earlier calls, which Chrome checks.
const read = () => {
  const rows = [...batch().querySelectorAll('.tool-activity')];

  return {
    expanded: toggle().getAttribute('aria-expanded'),
    summary: toggle().querySelector('.tool-batch-summary')?.textContent,
    failed: toggle().querySelector('.tool-batch-failed')?.textContent ?? '',
    earlier: batch().querySelector('.tool-batch-earlier')?.textContent ?? '',
    visible: rows.filter((row) => !row.hasAttribute('data-earlier')).length,
  };
};

const setup = async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false } },
  });

  seedToolBatch(queryClient);

  const view = await renderWebComponent(<ToolBatchFixture />, {
    queryClient,
    validateSearch: DashboardSearchSchema,
  });

  const select = async (scenario: string) => {
    const button = within(screen.getByRole('navigation', { name: 'Batch scenarios' })).getByRole(
      'button',
      { name: scenario },
    );

    await view.user.click(button);
    await waitFor(() => expect(button.getAttribute('aria-pressed')).toBe('true'));
  };

  const openRow = (summary: string) => {
    const row = [...batch().querySelectorAll('.tool-activity')]
      .find((item) => item.querySelector('.activity-label')?.textContent === summary)
      ?.querySelector('summary');

    if (!row) throw new Error(`The ${summary} call is missing.`);

    return view.user.click(row);
  };

  await waitFor(() => batch());

  return { ...view, select, openRow };
};

it('keeps the working batch open with its latest calls, and folds it when Visor moves on', async () => {
  const { select, user } = await setup();

  expect(read()).toEqual({
    expanded: 'true',
    summary: 'Working · 6 done',
    failed: '2 failed',
    earlier: 'Show 2 earlier',
    visible: 4,
  });

  await select('replying');
  expect(read()).toMatchObject({ expanded: 'false', visible: 0, earlier: '' });

  await select('replied');
  expect(read()).toEqual({
    expanded: 'false',
    summary: 'Ran 3 commands · read a file · edited a file · used grafana',
    failed: '2 failed',
    earlier: '',
    visible: 0,
  });

  // Pressing it is the owner's choice: everything shows, and it stays through a new state.
  await user.click(toggle());
  await waitFor(() => expect(batch().querySelectorAll('.tool-activity')).toHaveLength(6));
  expect(read()).toMatchObject({ expanded: 'true', visible: 6, earlier: '' });
  await select('replying');
  expect(read()).toMatchObject({ expanded: 'true', visible: 6 });
});

it('stays open on a call the owner opened', async () => {
  const { select, user } = await setup();
  const last = batch().querySelector('.tool-activity:last-child summary');

  if (!last) throw new Error('The last call is missing.');

  await user.click(last);
  await waitFor(() =>
    expect(batch().querySelector('details[open] .activity-command')?.textContent).toBe(
      '~/homelab $ docker compose config --quiet',
    ),
  );
  expect(batch().querySelector('.activity-command')?.textContent).toBe(
    '~/homelab $ docker compose config --quiet',
  );

  await select('replied');
  expect(read()).toMatchObject({ expanded: 'true' });
  expect(batch().querySelector('details[open] .activity-command')).not.toBeNull();
});

it('stays open when the turn stopped on a failure', async () => {
  const { select } = await setup();

  await select('stopped');
  expect(read()).toMatchObject({ expanded: 'true', failed: '3 failed', visible: 4 });
});

it('opens a tool call’s output full screen, and Escape comes back to the conversation', async () => {
  const { openRow, user } = await setup();
  const full = () => document.querySelector('.activity-output-full');

  await openRow('Read');

  const expand = await waitFor(() => {
    const button = document.querySelector<HTMLElement>('.activity-expand');

    if (!button) throw new Error('The output has no full screen button yet.');

    return button;
  });

  await user.click(expand);
  await waitFor(() => expect(full()).not.toBeNull());
  expect(full()?.textContent).toContain('image: arcane');
  expect(document.querySelector('.activity-full-heading')?.textContent).toContain('Read');

  // The dialog takes focus just after it opens, and Escape goes to whatever has it.
  const dialog = screen.getByRole('dialog');

  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  await user.keyboard('{Escape}');
  await waitFor(() => expect(full()).toBeNull());
});
