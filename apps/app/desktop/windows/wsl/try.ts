import { parseArgs } from 'node:util';

import { EditorTargetSchema } from '@visor/shared/code/editor';

import { windowsSystem } from '../system/system';
import { createWslEditor } from '../window/editor';
import { createWsl } from './command';
import { connectVisor } from './connect';
import { installUbuntu, readWslState, upgradeDistro } from './distros';
import { inspectDistro } from './inspect';
import { LinuxBuildSchema } from './linux-build';
import { createLinuxUser, LinuxUserSchema, suggestedLinuxName } from './linux-user';
import { updateWsl } from './version';

const HELP = `Tries the Windows app's WSL side without a window.

Usage: bun run windows:try <what> [--distro NAME] [--wsl PROGRAM]

  state           Say what WSL has.
  inspect         Say who Visor would run as in the distro, and what is there.
  start           Install Visor in the distro if it isn't there, start or join it,
                  and keep the distro awake until Ctrl-C.
                  Needs --build FILE (linux-build.json) and --downloads FOLDER.
                  --stop stops Visor again as soon as it answers.
  make-user       Make the distro's first user. The password is the first line of stdin.
                  --user NAME, or a name made from the Windows one.
  editor PROJECT [FILE] [LINE]
                  Print the address that opens it in VS Code.
  install-wsl     Install WSL, which asks for permission.
  update-wsl      Update WSL, which stops every distro that is running.
  install-ubuntu  Install Ubuntu if WSL has no distro, updating WSL first if it is too
                  old for it.
  upgrade         Move the distro to WSL 2.

  --distro        The default distro unless given.
  --wsl           Run this program in place of wsl.exe.
`;

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    distro: { type: 'string' },
    wsl: { type: 'string' },
    build: { type: 'string' },
    downloads: { type: 'string' },
    user: { type: 'string' },
    stop: { type: 'boolean', default: false },
  },
});

const wsl = createWsl(values.wsl ? [values.wsl] : undefined);
const interrupted = new AbortController();
const { signal } = interrupted;

const findDistro = async () => {
  if (values.distro) return values.distro;

  const state = await readWslState(wsl);

  const distro =
    state.kind === 'distros' ? state.distros.find(({ isDefault }) => isDefault) : undefined;

  if (!distro) throw new Error('There is no default distro. Name one with --distro.');

  return distro.name;
};

const start = async () => {
  if (!values.build || !values.downloads) throw new Error('Give --build and --downloads.');

  const build = LinuxBuildSchema.parse(await Bun.file(values.build).json());
  const target = await inspectDistro(wsl, await findDistro());

  if (target.kind === 'needs-user') throw new Error('That distro needs a user. Run make-user.');

  const visor = await connectVisor({
    wsl,
    target,
    build,
    downloads: values.downloads,
    onStep: (step) => {
      const progress = 'progress' in step ? step.progress : undefined;

      console.log(
        progress === undefined ? step.kind : `${step.kind} ${Math.round(progress * 100)}%`,
      );
    },
    signal,
  });

  console.log(`Visor answers at ${visor.origin}. Its profile is ${visor.profile}.`);

  if (!values.stop) {
    signal.addEventListener('abort', () => process.exit(0));
    await visor.ended;
    console.log('The distro stopped.');

    return;
  }

  await visor.stop();
  console.log('Visor stopped.');
};

const makeUser = async () => {
  for await (const password of console) {
    const name = values.user ?? suggestedLinuxName(windowsSystem.userName());

    await createLinuxUser(wsl, await findDistro(), LinuxUserSchema.parse({ name, password }));
    console.log(`Made ${name}.`);

    return;
  }
};

const openEditor = async ([project, file, line]: string[]) => {
  const target = EditorTargetSchema.parse({ project, file, line: line && Number(line) });

  const editor = createWslEditor({
    distro: await findDistro(),
    home: '',
    openExternal: (url) => {
      console.log(url);

      return true;
    },
  });

  await editor.open('', target);
};

const ACTIONS: Partial<Record<string, (rest: string[]) => Promise<unknown>>> = {
  state: async () => console.log(await readWslState(wsl)),
  inspect: async () => console.log(await inspectDistro(wsl, await findDistro())),
  start,
  'make-user': makeUser,
  editor: openEditor,
  'install-wsl': async () => console.log(await windowsSystem.installWsl()),
  'update-wsl': () => updateWsl(wsl, signal),
  'install-ubuntu': async () => console.log(await installUbuntu(wsl, signal)),
  upgrade: async () => upgradeDistro(wsl, await findDistro(), signal),
};

const [name = '', ...rest] = positionals;
const action = ACTIONS[name];

process.once('SIGINT', () => interrupted.abort());

if (action) {
  await action(rest).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
} else console.log(HELP);
