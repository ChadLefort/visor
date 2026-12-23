/** @vitest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import type { CliCapability } from '@visor/shared/cli/cli-capabilities';
import { dashboard } from '@visor/shared/home/dashboard.fixture';

import { installedToolsOptions } from '~/web/data/installed-tools';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { CronEditor } from './CronEditor';
import { cronFixture } from './sidebar-conversations.fixture';

const userAgent = Object.getOwnPropertyDescriptor(navigator, 'userAgent');

afterEach(() => {
  if (userAgent) Object.defineProperty(navigator, 'userAgent', userAgent);
  else Reflect.deleteProperty(navigator, 'userAgent');
});

// A new cron from a template, with one script to pick, saving through a fixture backend.
const openEditor = async () => {
  const saved: unknown[] = [];
  const queryClient = new QueryClient({ defaultOptions: { queries: { enabled: false } } });

  const view = await renderWebComponent(
    <CronEditor
      template={{
        name: 'Nightly bench',
        prompt: 'Report the results.',
        enabled: false,
        schedule: { kind: 'interval', every: 24, unit: 'hours' },
      }}
      onClose={() => undefined}
    />,
    {
      queryClient,
      dashboard: { ...dashboard, scripts: { folder: '/fixture/scripts', names: ['bench.sh'] } },
      handleRequest: async (request) => {
        if (new URL(request.url).pathname === '/api/crons' && request.method === 'POST') {
          saved.push(await request.json());

          return Response.json({});
        }

        return new URL(request.url).pathname.startsWith('/api/')
          ? Response.json({ error: 'No live services in this fixture' }, { status: 404 })
          : undefined;
      },
    },
  );

  const field = (label: string) => screen.queryByRole<HTMLInputElement>('textbox', { name: label });
  const timeLimit = () => field('Script time limit');

  const submit = () => {
    const button = document.querySelector<HTMLButtonElement>('button[type="submit"]');

    if (!button) throw new Error('The save button is missing.');

    return button;
  };

  const chooseScript = async (name: string) => {
    await view.user.click(screen.getByRole('button', { name: /^(No script|bench\.sh)/ }));
    await view.user.click(await screen.findByRole('option', { name }));
  };

  const typeOver = (input: HTMLInputElement, text: string) =>
    view.user.type(input, text, {
      initialSelectionStart: 0,
      initialSelectionEnd: input.value.length,
    });

  const saveWithKeyboard = () => view.user.keyboard('{Meta>}{Enter}{/Meta}');

  await screen.findByRole('button', { name: /^No script/ });

  return { ...view, saved, field, timeLimit, submit, chooseScript, typeOver, saveWithKeyboard };
};

it('script time limit appears only with a script and saves minutes', async () => {
  const editor = await openEditor();

  expect(editor.timeLimit()).toBeNull();
  await editor.chooseScript('bench.sh');
  await waitFor(() => expect(editor.timeLimit()).not.toBeNull());
  expect(editor.timeLimit()?.value).toBe('5');
  await editor.chooseScript('No script');
  await waitFor(() => expect(editor.timeLimit()).toBeNull());
  await editor.chooseScript('bench.sh');

  const input = await waitFor(() => {
    const found = editor.timeLimit();

    if (!found) throw new Error('The time limit is missing.');

    return found;
  });

  await editor.typeOver(input, '15');
  await editor.user.tab();
  await editor.user.click(editor.submit());
  await waitFor(() => expect(editor.saved).toHaveLength(1));
  expect(editor.saved[0]).toMatchObject({ script: 'bench.sh', scriptTimeoutMinutes: 15 });
});

for (const { label, initial, edited, expected } of [
  {
    label: 'Script time limit',
    initial: '5',
    edited: '15',
    expected: { script: 'bench.sh', scriptTimeoutMinutes: 15 },
  },
  {
    label: 'Every',
    initial: '24',
    edited: '48',
    expected: { schedule: { kind: 'interval', every: 48, unit: 'hours' } },
  },
]) {
  it(`Cmd+Enter commits the focused ${label} field`, async () => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Macintosh', configurable: true });

    const editor = await openEditor();

    await editor.chooseScript('bench.sh');

    const input = await waitFor(() => {
      const found = editor.field(label);

      if (!found) throw new Error(`${label} is missing.`);

      return found;
    });

    expect(input.value).toBe(initial);
    await editor.typeOver(input, edited);
    expect(document.activeElement).toBe(input);
    await editor.saveWithKeyboard();
    await waitFor(() => expect(editor.saved).toHaveLength(1));
    expect(editor.saved[0]).toMatchObject(expected);

    await waitFor(() => expect(input.disabled).toBe(false));
    await editor.user.clear(input);
    await editor.saveWithKeyboard();
    await waitFor(() => expect(editor.submit().disabled).toBe(true));
    expect(editor.saved).toHaveLength(1);

    await act(async () => input.focus());
    await editor.user.keyboard(edited);
    await editor.saveWithKeyboard();
    await waitFor(() => expect(editor.saved).toHaveLength(2));
    expect(editor.saved[1]).toMatchObject(expected);
  });
}

it('runs start new chats and archive by default, and the options keep or continue them', async () => {
  const editor = await openEditor();
  const keep = screen.getByRole<HTMLInputElement>('switch', { name: 'Keep finished runs visible' });

  expect(keep.checked).toBe(false);
  await editor.user.click(editor.submit());
  await waitFor(() => expect(editor.saved).toHaveLength(1));
  expect(editor.saved[0]).not.toHaveProperty('keepFinishedRuns');
  expect(editor.saved[0]).not.toHaveProperty('reuseChat');
  await waitFor(() => expect(keep.disabled).toBe(false));
  await editor.user.click(keep);
  await editor.user.click(screen.getByRole('radio', { name: 'Continue until resolved' }));
  await editor.user.click(editor.submit());
  await waitFor(() => expect(editor.saved).toHaveLength(2));
  expect(editor.saved[1]).toMatchObject({ keepFinishedRuns: true, reuseChat: 'unresolved' });
});

it('a schedule made from a todo or event reads as a schedule when it is edited too', async () => {
  await renderWebComponent(
    <CronEditor
      cron={{ ...cronFixture, runs: [], context: { todoIds: ['todo-fixture'] } }}
      onClose={() => undefined}
    />,
    {
      queryClient: new QueryClient({ defaultOptions: { queries: { enabled: false } } }),
      dashboard,
      handleRequest: (request) =>
        new URL(request.url).pathname.startsWith('/api/')
          ? Response.json({ error: 'No live services in this fixture' }, { status: 404 })
          : undefined,
    },
  );

  expect(await screen.findByRole('heading', { name: 'Edit schedule' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Save schedule' })).toBeTruthy();
});

const WORK_VM = {
  name: 'devvm-work',
  folder: '/fixture/work',
  running: true,
  clone: false,
  network: 'allowlist',
  image: 'docker',
  desktop: false,
};

const openSandboxedCron = async (cli: CliCapability[], vm: boolean) => {
  const saved: unknown[] = [];
  const queryClient = new QueryClient({ defaultOptions: { queries: { enabled: false } } });

  queryClient.setQueryData(installedToolsOptions.queryKey, {
    gh: false,
    cli,
    vm,
    visor: {
      inUse: { source: 'checkout' },
      capabilities: { status: 'missing' },
    },
  });

  const { user } = await renderWebComponent(
    <CronEditor cron={{ ...cronFixture, runs: [], sandboxed: true }} onClose={() => undefined} />,
    {
      queryClient,
      dashboard,
      handleRequest: async (request) => {
        const { pathname } = new URL(request.url);

        if (pathname === `/api/crons/${cronFixture.id}/edit`) {
          saved.push(await request.json());

          return Response.json({});
        }

        if (pathname === '/api/vms') {
          return Response.json([WORK_VM, { ...WORK_VM, folder: '/fixture/shop', clone: true }]);
        }

        return pathname.startsWith('/api/')
          ? Response.json({ error: 'No live services in this fixture' }, { status: 404 })
          : undefined;
      },
    },
  );

  const save = async () => {
    const count = saved.length;
    const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Save cron' });

    await waitFor(() => expect(button.disabled).toBe(false));
    await user.click(button);
    await waitFor(() => expect(saved).toHaveLength(count + 1));

    return saved.at(-1);
  };

  return { user, save };
};

it('editing a sandboxed cron keeps it sandboxed until someone picks a VM or runs it as themselves', async () => {
  const { user, save } = await openSandboxedCron(['vm-copies'], true);
  const vm = await screen.findByRole<HTMLInputElement>('radio', { name: 'work' });
  const none = screen.getByRole<HTMLInputElement>('radio', { name: 'No VM, runs as you' });

  expect([vm.checked, none.checked]).toEqual([false, false]);
  expect(screen.queryByRole('radio', { name: 'shop' })).toBeNull();
  expect(await save()).toMatchObject({ sandboxed: true });

  await user.click(vm);
  expect(await save()).toMatchObject({ sandboxed: true, vm: '/fixture/work' });

  await user.click(none);
  expect(await save()).not.toHaveProperty('sandboxed');
});

it.each([
  [['vm-copies'], 'Install devvm'],
  [[], 'Update your Visor CLI'],
] as [CliCapability[], string][])(
  'without VMs, a CLI offering %j says what to do: %s',
  async (cli, advice) => {
    await openSandboxedCron(cli, false);
    expect(await screen.findByText(new RegExp(advice))).toBeTruthy();
  },
);
