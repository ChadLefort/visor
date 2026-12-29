/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { Ticket } from '@visor/shared/chats/ticket';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';
import { EditProjectSchema } from '@visor/shared/projects/projects';
import type { EditProjectDto, Project } from '@visor/shared/projects/projects';
import { DEFAULT_WORKFLOW, RESEARCH_ONLY_WORKFLOW } from '@visor/shared/workflow/workflow-config';
import type { NamedWorkflow } from '@visor/shared/workflow/workflow-config';

import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { EditProject } from './EditProject';

const hotfix: NamedWorkflow = {
  id: 'hotfix',
  name: 'Hotfix',
  stages: DEFAULT_WORKFLOW.stages.filter((stage) => stage.id !== 'research'),
};

const settings = {
  ...settingsFixture,
  settings: { ...settingsFixture.settings, workflows: [RESEARCH_ONLY_WORKFLOW, hotfix] },
};

const vmFor = (folder: string) => ({
  name: 'devvm-fixture',
  folder,
  running: true,
  clone: false,
  network: 'allowlist',
  image: 'base',
  desktop: false,
});

type Opened = {
  others?: Project[];
  chats?: Ticket[];
  answer?: (path: string) => Response | undefined;
  read?: (path: string) => Response | undefined;
};

const open = async (
  project: Project,
  vms = [vmFor('/home/owner'), vmFor('/elsewhere')],
  { others = [], chats = [], answer, read }: Opened = {},
) => {
  const saves: EditProjectDto[] = [];
  const asked: { path: string; body: unknown }[] = [];
  const shown = { ...dashboard, chats, projects: [project, ...others] };

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings') return Response.json(settings);

    if (pathname === '/api/dashboard') return Response.json(shown);

    if (pathname === '/api/tools') {
      return Response.json({ gh: true, cli: ['vm-copies'], vm: true });
    }

    if (pathname === '/api/vms') return Response.json(vms);

    if (pathname === '/api/projects/files') {
      return Response.json({
        files: [
          { path: '.env', picked: true },
          { path: '.env.production', picked: false },
        ],
      });
    }

    if (pathname === '/api/projects/setup') {
      asked.push({ path: pathname, body: await request.json() });

      return Response.json({ ok: true });
    }

    if (pathname.startsWith('/api/vms/') && request.method === 'GET') return read?.(pathname);

    if (pathname.startsWith('/api/vms/')) {
      asked.push({ path: pathname, body: await request.json() });

      return answer?.(pathname);
    }

    if (pathname !== '/api/projects/edit') return undefined;

    saves.push(EditProjectSchema.parse(await request.json()));

    return Response.json({ ok: true });
  };

  const page = await renderWebComponent(<EditProject project={project} />, {
    handleRequest,
    dashboard: shown,
  });

  return { ...page, saves, asked };
};

const site: Project = { path: '/home/owner/site', name: 'Site' };

const picker = () => screen.findByRole('button', { name: /Workflow$/ });

const pick = async (page: Awaited<ReturnType<typeof open>>, name: string) => {
  await waitFor(async () => expect((await picker()).hasAttribute('disabled')).toBe(false));
  await page.user.click(await picker());
  await page.user.click(await screen.findByRole('option', { name }));
};

const save = (page: Awaited<ReturnType<typeof open>>) =>
  page.user.click(screen.getByRole('button', { name: 'Save' }));

it("saves the project's workflow, and none for Default", async () => {
  const page = await open(site);

  await pick(page, 'Hotfix');
  await save(page);
  await waitFor(() => expect(page.saves).toHaveLength(1));
  expect(page.saves[0]?.workflow).toBe('hotfix');
});

it('picking Default clears the workflow the project had', async () => {
  const page = await open({ ...site, workflow: 'research-only' });

  await waitFor(async () => expect((await picker()).textContent).toContain('Research only'));
  await pick(page, 'Default');
  await save(page);
  await waitFor(() => expect(page.saves).toHaveLength(1));
  expect(page.saves[0]).not.toHaveProperty('workflow');
});

it('shows a workflow since removed as Default, and saves none for it', async () => {
  const page = await open({ ...site, workflow: 'removed-since' });

  await waitFor(async () => expect((await picker()).hasAttribute('disabled')).toBe(false));
  expect((await picker()).textContent).toContain('Default');
  await save(page);
  await waitFor(() => expect(page.saves).toHaveLength(1));
  expect(page.saves[0]).not.toHaveProperty('workflow');
});

it("a project's own memory budget saves, and Use the global budget clears it", async () => {
  const page = await open({ ...site, memoryBudget: 9000 });
  const slider = await screen.findByRole<HTMLInputElement>('slider', { name: 'Memory budget' });

  expect(slider.value).toBe('9000');
  await page.user.click(screen.getByRole('button', { name: /^Use the global budget/ }));
  await waitFor(() => expect(slider.value).toBe('5000'));
  await save(page);
  await waitFor(() => expect(page.saves).toHaveLength(1));
  expect(page.saves[0]).not.toHaveProperty('memoryBudget');
});

const runsIn = () => screen.findByRole('button', { name: /Runs in$/ });

it('assigns the project to a VM that holds it, and back to this computer', async () => {
  const page = await open(site);

  await page.user.click(await runsIn());
  expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
    'This computer',
    'owner VM',
  ]);
  await page.user.click(screen.getByRole('option', { name: 'owner VM' }));
  await save(page);
  await waitFor(() => expect(page.saves).toHaveLength(1));
  expect(page.saves[0]?.vm).toBe('/home/owner');
  page.unmount();

  const assigned = await open({ ...site, vm: '/home/owner' });

  await assigned.user.click(await runsIn());
  await assigned.user.click(await screen.findByRole('option', { name: 'This computer' }));
  await save(assigned);
  await waitFor(() => expect(assigned.saves).toHaveLength(1));
  expect(assigned.saves[0]?.vm).toBeNull();
});

it('offers a project its own VM before it’s made', async () => {
  const page = await open(site, []);

  await page.user.click(await runsIn());
  await page.user.click(await screen.findByRole('option', { name: 'site VM' }));
  await save(page);
  await waitFor(() => expect(page.saves).toHaveLength(1));
  expect(page.saves[0]?.vm).toBe('/home/owner/site');
});

it("lists the project's VM once it is gone, until another is picked", async () => {
  const page = await open({ ...site, vm: '/gone/site' });

  await page.user.click(await runsIn());
  expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
    'This computer',
    'owner VM',
    'site VM',
  ]);
  expect(screen.getByRole('option', { name: 'site VM' }).getAttribute('aria-selected')).toBe(
    'true',
  );
});

const deleteVm = async (page: Awaited<ReturnType<typeof open>>) => {
  await page.user.click(await screen.findByRole('button', { name: 'Delete VM' }));

  const dialog = await screen.findByRole('alertdialog');

  return {
    dialog,
    confirm: () => page.user.click(within(dialog).getByRole('button', { name: 'Delete VM' })),
  };
};

it('deletes the project’s VM once its chats were named, and runs new chats here again', async () => {
  const inVm = {
    ...generalTicket,
    key: 'chat-1',
    summary: 'Fix the cart',
    vm: site.path,
    workspace: `/in-vm${site.path}`,
  };

  const page = await open({ ...site, vm: site.path }, [{ ...vmFor(site.path), clone: true }], {
    chats: [inVm],
    answer: () => Response.json({ removed: true }),
  });

  const { dialog, confirm } = await deleteVm(page);

  expect(dialog.textContent).toContain('devvm-fixture');
  expect(dialog.textContent).toContain('messages');
  expect(dialog.textContent).toContain('Fix the cart');
  expect(page.asked).toEqual([]);

  await confirm();
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(page.asked).toEqual([{ path: '/api/vms/remove', body: { folder: site.path } }]);

  await save(page);
  await waitFor(() => expect(page.saves).toHaveLength(1));
  expect(page.saves[0]?.vm).toBeNull();
});

it('names the other projects that share a VM before it deletes it', async () => {
  const page = await open({ ...site, vm: '/home/owner' }, undefined, {
    others: [
      { path: '/home/owner/docs', name: 'Docs' },
      { path: '/elsewhere/blog', name: 'Blog' },
    ],
  });

  const { dialog } = await deleteVm(page);

  expect(dialog.textContent).toContain('Docs');
  expect(dialog.textContent).not.toContain('Blog');
});

it('keeps the VM and says why when it holds work, with the button that brings it back', async () => {
  const refusal = 'This VM has commits that aren’t on this computer yet. Bring them back first.';

  const page = await open({ ...site, vm: site.path }, [{ ...vmFor(site.path), clone: true }], {
    answer: (path) =>
      path === '/api/vms/remove'
        ? Response.json({ error: refusal }, { status: 400 })
        : Response.json({ message: 'Brought back devvm/main (1 commit)' }),
  });

  const { dialog, confirm } = await deleteVm(page);

  await confirm();
  await within(dialog).findByText(refusal);
  await page.user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await page.user.click(await screen.findByRole('button', { name: 'Bring commits back' }));
  await waitFor(() =>
    expect(page.asked.at(-1)).toEqual({
      path: '/api/vms/bring-back',
      body: { folder: site.path },
    }),
  );
  await save(page);
  await waitFor(() => expect(page.saves).toHaveLength(1));
  expect(page.saves[0]?.vm).toBe(site.path);
});

it('leaves where a project runs unanswered when something else is saved', async () => {
  const page = await open(site);

  await runsIn();
  await save(page);
  await waitFor(() => expect(page.saves).toHaveLength(1));
  expect(page.saves[0]).not.toHaveProperty('vm');
  expect(page.asked).toEqual([]);
});

it('saves which files the VM gets only once one was ticked or unticked', async () => {
  const page = await open({ ...site, vm: site.path }, []);
  const production = await screen.findByRole('checkbox', { name: /^\.env\.production/ });

  expect((production as HTMLInputElement).checked).toBe(false);
  await page.user.click(production);
  await save(page);
  await waitFor(() => expect(page.saves).toHaveLength(1));
  expect(page.asked).toEqual([
    {
      path: '/api/projects/setup',
      body: { path: site.path, files: ['.env', '.env.production'] },
    },
  ]);
});

const ownVm = { ...vmFor(site.path), clone: true };
const place = { folder: site.path, project: site.path };

it('allows a blocked host', async () => {
  const page = await open({ ...site, vm: site.path }, [ownVm], {
    read: () => Response.json({ hosts: [{ host: 'fonts.example.com', port: 443 }] }),
    answer: () => Response.json({ hosts: [] }),
  });

  await page.user.click(await screen.findByRole('button', { name: 'Allow fonts.example.com:443' }));
  await waitFor(() => expect(screen.queryByText(/fonts.example.com/)).toBeNull());
  expect(page.asked).toEqual([
    { path: '/api/vms/allow', body: { folder: site.path, host: 'fonts.example.com', port: 443 } },
  ]);
});

it.each([
  ['Use the VM’s', '/api/vms/files/use-vms'],
  ['Use mine', '/api/vms/files/use-mine'],
])(
  'shows both versions of a file changed in both places, and takes one with %s',
  async (name, path) => {
    const file = { path: '.env', worktree: 'PROJ-1' };

    const page = await open({ ...site, vm: site.path, filesPicked: true }, [ownVm], {
      read: (path) => {
        if (path === '/api/vms/files') return Response.json({ kept: [file] });

        return Response.json(
          path === '/api/vms/files/both'
            ? { mine: 'API_URL=1', theirs: 'REDIS_URL=1' }
            : { hosts: [] },
        );
      },
      answer: () => Response.json({ kept: [] }),
    });

    const changed = await screen.findByRole('listitem', {
      name: '.env in PROJ-1 changed in both places',
    });

    await page.user.click(within(changed).getByRole('button', { name: 'See both' }));
    expect(await within(changed).findByText('API_URL=1')).toBeTruthy();
    expect(within(changed).getByText('REDIS_URL=1')).toBeTruthy();
    await page.user.click(within(changed).getByRole('button', { name }));
    await waitFor(() => expect(screen.queryByText(/changed in both places/)).toBeNull());
    expect(page.asked).toEqual([{ path, body: { ...place, ...file } }]);
  },
);
