/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { CopilotServerStatus } from '@visor/shared/code/copilot';

import { renderWebComponent } from '@/web/testing/render.fixture';

import { CopilotDownload } from './CopilotDownload';

const backend = (failFirst = false) => {
  let status: CopilotServerStatus = { state: 'missing' };
  let downloads = 0;

  const handleRequest = async (request: Request) => {
    if (new URL(request.url).pathname !== '/api/copilot-server')
      return new Response(null, { status: 404 });

    if (request.method === 'DELETE') status = { state: 'missing' };

    if (request.method === 'POST') {
      downloads += 1;
      status =
        failFirst && downloads === 1
          ? { state: 'missing', error: 'Couldn’t download the Copilot language server.' }
          : { state: 'ready', downloaded: true };
    }

    return Response.json(status);
  };

  return { handleRequest, downloads: () => downloads };
};

test('downloads Copilot’s server when asked, and removes it again', async () => {
  const server = backend();
  const { user } = await renderWebComponent(<CopilotDownload />, server);

  expect(await screen.findByText(/From GitHub, about 100 MB/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Download Copilot' }));

  expect(await screen.findByText('Copilot language server · 140 MB')).toBeTruthy();
  expect(server.downloads()).toBe(1);

  await user.click(screen.getByRole('button', { name: 'Remove' }));
  expect(await screen.findByRole('button', { name: 'Download Copilot' })).toBeTruthy();
});

test('offers no download while suggestions are off', async () => {
  await renderWebComponent(<CopilotDownload offerDownload={false} />, backend());

  await waitFor(() => expect(screen.queryByRole('button')).toBeNull());
});

test('says why a download failed and offers it again', async () => {
  const server = backend(true);
  const { user } = await renderWebComponent(<CopilotDownload />, server);

  await user.click(await screen.findByRole('button', { name: 'Download Copilot' }));

  expect((await screen.findByRole('alert')).textContent).toBe(
    'Couldn’t download the Copilot language server.',
  );
  await user.click(screen.getByRole('button', { name: 'Try the download again' }));
  expect(await screen.findByRole('button', { name: 'Remove' })).toBeTruthy();
  expect(server.downloads()).toBe(2);
});
