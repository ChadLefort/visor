/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { MAX_PROJECTS_AT_ONCE } from '@visor/shared/projects/projects';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import type { DesktopBrowserBridge } from '~/desktop/interactions';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { AddProject } from './AddProject';

const site = { path: '/home/owner/development/site', name: 'site' };

const FOUND = [
  { path: '/home/owner/development/api', name: 'api' },
  { path: '/home/owner/development/docs', name: 'docs' },
  site,
];

const backend = (found = FOUND, vm = false) => {
  const added: string[][] = [];
  const places: unknown[] = [];

  const handleRequest = async (request: Request) => {
    const url = new URL(request.url);

    if (url.pathname === '/api/projects/repositories') return Response.json(found);

    if (url.pathname === '/api/projects' && request.method === 'POST') {
      const { paths, inVm } = (await request.json()) as { paths: string[]; inVm?: boolean };

      if (paths.includes('/home/owner/notes')) {
        return Response.json(
          { error: "/home/owner/notes isn't a Git repository.", code: 'invalid-request' },
          { status: 400 },
        );
      }

      added.push(paths);
      places.push(inVm);

      return Response.json({ ok: true });
    }

    if (url.pathname === '/api/tools') return Response.json({ gh: true, cli: [], vm });

    if (url.pathname === '/api/folders') return Response.json([]);

    return undefined;
  };

  return { added, places, handleRequest };
};

const open = async (desktop?: DesktopBrowserBridge, found?: typeof FOUND, vm?: boolean) => {
  const { added, places, handleRequest } = backend(found, vm);

  const page = await renderWebComponent(<AddProject projects={[site]} label="Add a project" />, {
    handleRequest,
    desktop,
  });

  await page.user.click(screen.getByRole('button', { name: 'Add a project' }));

  return { ...page, added, places };
};

const type = async (page: Awaited<ReturnType<typeof open>>, name: string, path: string) => {
  const field = await screen.findByRole('searchbox', { name });

  act(() => field.focus());
  fireEvent.change(field, { target: { value: path } });
  await page.user.keyboard('{Enter}');
};

it('adds a typed repository directory, and says why a directory is no repository', async () => {
  const page = await open();

  await page.user.click(await screen.findByRole('button', { name: /Choose a repository/ }));
  await type(page, 'Repository directory', '/home/owner/notes');

  expect((await screen.findByRole('alert')).textContent).toContain("isn't a Git repository");

  await type(page, 'Repository directory', '/home/owner/lab');

  await waitFor(() => expect(page.added).toEqual([['/home/owner/lab']]));
});

it("offers a directory's repositories that aren't projects yet, all chosen, and adds the ones kept", async () => {
  const page = await open();

  await page.user.click(
    await screen.findByRole('button', { name: /Add repositories from a directory/ }),
  );
  await type(page, 'Directory to look in', '~/development');

  const found = await screen.findAllByRole('checkbox');

  expect(found.map((box) => (box as HTMLInputElement).checked)).toEqual([true, true]);
  expect(screen.queryByText('/home/owner/development/site')).toBeNull();

  await page.user.click(found[1]);
  await page.user.click(screen.getByRole('button', { name: 'Add 1 project' }));

  await waitFor(() => expect(page.added).toEqual([['/home/owner/development/api']]));
});

it("uses the desktop app's directory dialog in place of typing", async () => {
  const page = await open(fakeDesktopBridge({ chooseFolder: async () => '/home/owner/lab' }));

  await page.user.click(await screen.findByRole('button', { name: /Choose a repository/ }));

  await waitFor(() => expect(page.added).toEqual([['/home/owner/lab']]));
  expect(screen.queryByRole('searchbox')).toBeNull();
});

it('checks only as many repositories as one add takes, and says so', async () => {
  const many = Array.from({ length: MAX_PROJECTS_AT_ONCE + 1 }, (_, index) => {
    const name = `repo-${String(index).padStart(3, '0')}`;

    return { path: `/home/owner/development/${name}`, name };
  });

  const page = await open(undefined, many);

  await page.user.click(
    await screen.findByRole('button', { name: /Add repositories from a directory/ }),
  );
  await type(page, 'Directory to look in', '~/development');

  const found = await screen.findAllByRole('checkbox');

  expect(found.filter((box) => (box as HTMLInputElement).checked)).toHaveLength(
    MAX_PROJECTS_AT_ONCE,
  );
  expect(screen.getByRole('status').textContent).toContain(`up to ${MAX_PROJECTS_AT_ONCE}`);

  await page.user.click(found.at(-1) as HTMLElement);
  expect(
    screen.getByRole('button', { name: `Add ${MAX_PROJECTS_AT_ONCE + 1} projects` }),
  ).toHaveProperty('disabled', true);

  await page.user.click(found[0]);
  await page.user.click(
    screen.getByRole('button', { name: `Add ${MAX_PROJECTS_AT_ONCE} projects` }),
  );

  await waitFor(() => expect(page.added[0]).toHaveLength(MAX_PROJECTS_AT_ONCE));
});

it('adds a project to a VM unless this computer is picked, where devvm is installed', async () => {
  const desktop = fakeDesktopBridge({ chooseFolder: async () => '/home/owner/development/api' });

  for (const [picks, place] of [
    [[], true],
    [['This computer'], false],
  ] as const) {
    const page = await open(desktop, FOUND, true);

    await screen.findByRole('radio', { name: /^VM/ });

    for (const name of picks) {
      await page.user.click(screen.getByRole('radio', { name: new RegExp(`^${name}`) }));
    }

    await page.user.click(await screen.findByRole('button', { name: /Choose a repository/ }));
    await waitFor(() => expect(page.places).toEqual([place]));
    page.unmount();
  }
});

it('says nothing about where a project runs without devvm', async () => {
  const desktop = fakeDesktopBridge({ chooseFolder: async () => '/home/owner/development/api' });
  const page = await open(desktop);

  await page.user.click(await screen.findByRole('button', { name: /Choose a repository/ }));
  await waitFor(() => expect(page.places).toEqual([undefined]));
  expect(screen.queryByRole('radio')).toBeNull();
});
