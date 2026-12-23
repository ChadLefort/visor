/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { useQuery } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import type { Run, Split } from '@visor/shared/workflow/orchestration';
import { testQueryClient } from '@visor/testing/render.fixture';
import type { FC } from 'react';

import { snapshotKey } from '~/web/data/query-keys';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { answerInstances } from './instances-data.fixture';
import { RunsPanel } from './RunsPanel';

const KEY = snapshotKey('chat-loader');

const run: Run = {
  key: 'chat-fixtures',
  line: 'fixtures',
  title: 'Port the chamber fixtures',
  state: 'working',
};

const Panel: FC = () => {
  const split = useQuery({
    queryKey: KEY,
    queryFn: (): { split?: Split } => ({ split: { mode: 'orchestrator', runs: [run] } }),
    staleTime: Infinity,
  }).data?.split;

  return (
    <RunsPanel
      orchestrator={{ key: 'chat-loader', repository: '/projects/chambers' }}
      runs={split?.runs ?? []}
      onAddRun={() => {}}
    />
  );
};

const render = async (move: (body: unknown) => Response, answer = answerInstances) => {
  const queryClient = testQueryClient();

  queryClient.setQueryData(KEY, { split: { mode: 'orchestrator', runs: [run] } });

  const page = await renderWebComponent(<Panel />, {
    queryClient,
    handleRequest: async (request) => {
      if (new URL(request.url).pathname.endsWith('/runs/chat-fixtures/move')) {
        return move(await request.json());
      }

      return answer(request);
    },
  });

  const menu = page.aria.createTester('Menu', {
    root: screen.getByRole('button', { name: 'More for Port the chamber fixtures' }),
  });

  await menu.open();

  const item = menu
    .getOptions()
    .find((option) => option.textContent === 'Move to another instance');

  if (!item) throw new Error('Move is missing.');

  await page.user.click(item);

  const dialog = await screen.findByRole('alertdialog');

  return { ...page, dialog };
};

it('lists where a run can go, and keeps a refusal in the dialog', async () => {
  const { user, dialog } = await render(() =>
    Response.json({ error: 'Studio is busy with another move.' }, { status: 409 }),
  );

  const targets = await waitFor(() => {
    const radios = within(dialog).getAllByRole('radio');

    expect(radios).toHaveLength(3);

    return radios;
  });

  expect(targets.map((radio) => radio.closest('label')?.textContent)).toEqual([
    'SStudioHas the repository',
    'TTowerWill clone it',
    "GGLaDOSDoesn't answer",
  ]);
  expect(targets.map((radio) => radio.hasAttribute('disabled'))).toEqual([false, false, true]);

  await user.click(targets[0]);
  await user.click(within(dialog).getByRole('button', { name: 'Move' }));

  expect((await within(dialog).findByRole('alert')).textContent).toContain(
    'Studio is busy with another move.',
  );
});

it('offers this machine’s own VMs when nothing is linked', async () => {
  const sent: unknown[] = [];
  const shop = { url: '/in-vm/projects/chambers', name: 'chambers VM' };

  const { user, dialog } = await render(
    (body) => {
      sent.push(body);

      return Response.json({ split: { mode: 'orchestrator', runs: [run] } });
    },
    (request) =>
      new URL(request.url).pathname === '/api/link'
        ? Response.json({ linked: false, vms: [shop] })
        : undefined,
  );

  await user.click(await within(dialog).findByRole('radio', { name: /chambers VM/ }));
  await user.click(within(dialog).getByRole('button', { name: 'Move' }));
  await waitFor(() => expect(sent).toEqual([{ instance: shop.url }]));
});

it('shows a moved run as moved, with nothing left to do but open it', async () => {
  const sent: unknown[] = [];

  const { user, aria, dialog } = await render((body) => {
    sent.push(body);

    return Response.json({
      split: {
        mode: 'orchestrator',
        runs: [
          { ...run, state: 'moved', movedTo: { url: 'https://tower.example.test', name: 'Tower' } },
        ],
      },
    });
  });

  await user.click(await within(dialog).findByRole('radio', { name: /Tower/ }));
  await user.click(within(dialog).getByRole('button', { name: 'Move' }));

  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(sent).toEqual([{ instance: 'https://tower.example.test' }]);
  expect(await screen.findByText('MacBook · Moved to Tower')).toBeTruthy();

  const menu = aria.createTester('Menu', {
    root: screen.getByRole('button', { name: 'More for Port the chamber fixtures' }),
  });

  await menu.open();
  expect(menu.getOptions().map((option) => option.textContent)).toEqual(['Open']);
});
