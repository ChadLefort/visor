import { GITHUB } from '@visor/shared/site';
import { isWebOrigin } from '@visor/shared/wire';

import type { WindowsSystem } from '../system/system';
import type { SavedChoice } from '../window/saved';
import type { Wsl } from '../wsl/command';
import { connectVisor } from '../wsl/connect';
import type { VisorInWsl } from '../wsl/connect';
import { installUbuntu, readWslState, upgradeDistro } from '../wsl/distros';
import type { Distro } from '../wsl/distros';
import { inspectDistro } from '../wsl/inspect';
import type { LinuxBuild } from '../wsl/linux-build';
import { createLinuxUser, LinuxUserSchema, suggestedLinuxName } from '../wsl/linux-user';
import { installAvahi, networkOf, shutDownWsl } from '../wsl/network';
import { WslProblem } from '../wsl/problem';
import { answersAsVisor } from '../wsl/reachable';
import { updateWsl } from '../wsl/version';
import type { SetupAction } from './actions';
import type { ProblemCode } from './problems';
import type { SetupView, UserError, ViewOf } from './screens';

export type Connection =
  { kind: 'wsl'; visor: VisorInWsl; offersNetwork: boolean } | { kind: 'visor'; url: string };

type InUse = { distro: () => string | undefined; leave: () => Promise<boolean> };

export type SetupEntry =
  | { kind: 'start' }
  | { kind: 'switch'; from: InUse }
  | { kind: 'network'; distro: string; from: InUse }
  | { kind: 'stopped'; distro: string };

export type SetupWindow = {
  show: (view: SetupView) => void;
  onAction: (listener: (action: SetupAction) => void) => () => void;
  closed: AbortSignal;
};

export type SetupOptions = {
  wsl: Wsl;
  system: WindowsSystem;
  saved: SavedChoice;
  build: LinuxBuild;
  downloads: string;
  launcher: string;
  openExternal: (url: string) => void;
  takeUpdateFailure?: () => string | undefined;
};

type Setup = SetupOptions & {
  window: SetupWindow;
  inUse?: InUse;
  started: (work: Promise<unknown>) => void;
};

type Next = Step | Connection | 'closed';

type Step = {
  distro?: string;
  back?: Step;
  run: (setup: Setup) => Promise<Next>;
};

const UBUNTU = 'Ubuntu';
const VIRTUALIZATION_GUIDE = 'https://aka.ms/enablevirtualization';
const LATEST_RELEASE = `${GITHUB}/releases/latest`;
const ANSWER_MS = 10_000;

class Cancelled extends Error {}

const ask = ({ window }: Setup, view: SetupView) =>
  new Promise<SetupAction>((resolve) => {
    const stop = window.onAction((action) => {
      stop();
      resolve(action);
    });

    window.show(view);
  });

const cancellable = async <T>(
  { window, started }: Setup,
  work: (signal: AbortSignal) => Promise<T>,
) => {
  const cancel = new AbortController();

  const stop = window.onAction(({ action }) => {
    if (action === 'cancel') cancel.abort(new Cancelled());
  });

  const working = work(AbortSignal.any([cancel.signal, window.closed]));

  started(working);

  try {
    return await working;
  } finally {
    stop();
  }
};

const leaveInUse = async (setup: Setup) => {
  setup.window.closed.throwIfAborted();

  return setup.inUse?.leave() ?? true;
};

const restartIsDue = async ({ saved, system }: Setup) => {
  const { wslInstalledAt } = await saved.read();

  return wslInstalledAt !== undefined && wslInstalledAt > system.bootedAt();
};

const visorAddress = (typed: string) => {
  const address = typed.trim();
  const url = /^https?:\/\//i.test(address) ? address : `https://${address}`;
  const origin = URL.parse(url)?.origin;

  return address && origin && isWebOrigin(origin) ? origin : undefined;
};

const anotherVisor = (back: Step, address = '', error?: string): Step => ({
  run: async (setup) => {
    const action = await ask(setup, { kind: 'another-visor', address, error });

    if (action.action !== 'connect') return back;

    const typed = action.address;
    const url = visorAddress(typed);

    if (!url) {
      return anotherVisor(
        back,
        typed,
        'That isn’t an address. It looks like https://visor-studio.local:3141.',
      );
    }

    setup.window.show({ kind: 'another-visor', address: typed, busy: true });

    const answers = await answersAsVisor(url, {
      signal: setup.window.closed,
      timeoutMs: ANSWER_MS,
      anyCertificate: true,
    });

    if (!answers) return anotherVisor(back, typed, noAnswer(url));

    if (!(await leaveInUse(setup))) return back;

    await setup.saved.write({ connect: { kind: 'visor', url } });

    return { kind: 'visor', url };
  },
});

const noAnswer = (url: string) =>
  `No Visor answered at ${url}. Check the address, and that Visor is running there and shared on your network.`;

const restartToFinish = (error?: string): Step => ({
  run: async (setup) => {
    const { saved, system, launcher } = setup;

    const opensItself = await system.openAfterRestart(launcher).then(
      () => true,
      () => false,
    );

    if (!(await restartIsDue(setup))) {
      await saved.write({ wslInstalledAt: Date.now() });
    }

    const { action } = await ask(setup, { kind: 'restart', opensItself, error });

    if (action !== 'restart-now') return 'closed';

    return system.restart().then(
      () => 'closed',
      () => restartToFinish('Windows didn’t restart. Restart it from the Start menu.'),
    );
  },
});

const needsWsl = (error?: string): Step => ({
  run: async (setup) => {
    const { saved, system, window, wsl } = setup;
    const { action } = await ask(setup, { kind: 'needs-wsl', error });

    if (action === 'another-visor') return anotherVisor(needsWsl());

    window.show({ kind: 'needs-wsl', busy: true });

    const installed = await system.installWsl();

    if (installed) await saved.write({ wslInstalledAt: Date.now() });

    const state = await readWslState(wsl);

    if (state.kind === 'distros') return start;

    if (state.kind === 'no-distro') return addUbuntu;

    return installed
      ? restartToFinish()
      : needsWsl(
          'WSL wasn’t installed. Allow it when Windows asks, and check your internet connection.',
        );
  },
});

const askForUbuntu: Step = {
  run: async (setup) => {
    const { action } = await ask(setup, { kind: 'install-ubuntu' });

    return action === 'another-visor' ? anotherVisor(askForUbuntu) : addUbuntu;
  },
};

const addUbuntu: Step = {
  distro: UBUNTU,
  back: askForUbuntu,
  run: async (setup) => {
    setup.window.show({ kind: 'setting-up', distro: UBUNTU, step: { kind: 'distro' } });

    const answer = await cancellable(setup, (signal) => installUbuntu(setup.wsl, signal));

    if (answer === 'installed') return start;

    const { wslInstalledAt } = await setup.saved.read();
    const restarted = wslInstalledAt !== undefined && !(await restartIsDue(setup));

    if (restarted) throw new WslProblem('ubuntu-failed', 'Windows still asks for a restart.');

    return restartToFinish();
  },
};

const chooseDistro = (selected?: string): Step => ({
  run: async (setup) => {
    const state = await readWslState(setup.wsl);

    if (state.kind !== 'distros') return start;

    const { distros } = state;

    const action = await ask(setup, {
      kind: 'choose',
      distros,
      selected: selected ?? setup.inUse?.distro(),
    });

    switch (action.action) {
      case 'choose':
        setup.window.show({ kind: 'opening' });

        return open(action.distro, chooseDistro(action.distro));
      case 'upgrade':
        return upgrade(action.distro, distros);
      default:
        return anotherVisor(chooseDistro(selected));
    }
  },
});

const upgrade = (distro: string, distros: readonly Distro[]): Step => ({
  distro,
  run: async ({ window, wsl }) => {
    window.show({ kind: 'choose', distros, upgrading: distro });
    await upgradeDistro(wsl, distro, window.closed);

    return chooseDistro(distro);
  },
});

const hasOtherDistros = async ({ wsl }: Setup, distro: string) => {
  const state = await readWslState(wsl);

  return state.kind === 'distros' && state.distros.some(({ name }) => name !== distro);
};

const userError = ({
  name,
  password,
  again,
}: Record<UserError['field'], string>): UserError | undefined => {
  if (!LinuxUserSchema.shape.name.safeParse(name).success) {
    return {
      field: 'name',
      message:
        'Start the user name with a small letter, and use only small letters, numbers, - and _.',
    };
  }

  if (!LinuxUserSchema.shape.password.safeParse(password).success) {
    return { field: 'password', message: 'Type a password.' };
  }

  return password === again
    ? undefined
    : { field: 'again', message: 'The passwords don’t match. Type both again.' };
};

const makeUser = (distro: string, back?: Step, typed?: string, error?: UserError): Step => ({
  distro,
  run: async (setup) => {
    const { system, window, wsl } = setup;
    const name = typed ?? suggestedLinuxName(system.userName());
    const otherDistros = await hasOtherDistros(setup, distro);
    const view = { kind: 'make-user', distro, name, otherDistros, error } as const;
    const action = await ask(setup, view);

    if (action.action === 'choose-distro') return chooseDistro();

    if (action.action !== 'make-user') return anotherVisor(makeUser(distro, back));

    const refused = userError(action);

    if (refused) return makeUser(distro, back, action.name, refused);

    const { name: picked, password } = action;

    window.show({ kind: 'make-user', distro, name: picked, otherDistros, busy: true });
    await createLinuxUser(wsl, distro, { name: picked, password });

    return open(distro, back);
  },
});

const open = (distro: string, back?: Step): Step => ({
  distro,
  back,
  run: async (setup) => {
    const { build, downloads, inUse, saved, system, takeUpdateFailure, window, wsl } = setup;

    if (inUse?.distro() === distro) return 'closed';

    const target = await inspectDistro(wsl, distro);

    if (target.kind === 'needs-user') return makeUser(distro, back);

    if (!(await leaveInUse(setup))) return chooseDistro(distro);

    await saved.write({ connect: { kind: 'distro', name: distro } });

    const update = target.builds.length > 0;
    let installing: ViewOf<'setting-up'> | undefined;

    const visor = await cancellable(setup, (signal) => {
      signal.addEventListener('abort', () => {
        if (installing) window.show({ ...installing, cancelling: true });
      });

      return connectVisor({
        wsl,
        target,
        build,
        downloads,
        takeUpdateFailure,
        signal,
        onStep: (step) => {
          if (installing || step.kind === 'installing') {
            installing = { kind: 'setting-up', distro, step, update };
          }

          window.show(installing ?? { kind: 'opening' });
        },
      });
    });

    const { mirrored, avahi } = target.network;

    return {
      kind: 'wsl',
      visor,
      offersNetwork: system.canMirrorNetwork() && !(mirrored && avahi),
    };
  },
});

const connectNetwork = (distro: string, error?: string): Step => ({
  distro,
  run: async (setup) => {
    const { mirrored } = await networkOf(setup.wsl, distro);
    const { action } = await ask(setup, { kind: 'network', distro, restartsWsl: !mirrored, error });

    return action === 'connect-network' ? joinNetwork(distro, !mirrored) : 'closed';
  },
});

const joinNetwork = (distro: string, restartsWsl: boolean): Step => ({
  distro,
  run: async (setup) => {
    const { system, window, wsl } = setup;

    const show = (doing: ViewOf<'network'>['doing']) =>
      window.show({ kind: 'network', distro, restartsWsl, doing });

    show('firewall');

    if (!(await system.openPorts())) {
      return connectNetwork(
        distro,
        'Windows didn’t let Visor change its firewall, so nothing changed. Allow it when Windows asks.',
      );
    }

    show('avahi');
    await cancellable(setup, (signal) => installAvahi(wsl, distro, signal));

    if (!(await leaveInUse(setup))) return 'closed';

    if (!restartsWsl) return open(distro);

    show('wsl');
    await system.mirrorNetwork();
    await shutDownWsl(wsl);

    if (!(await networkOf(wsl, distro)).mirrored) {
      return problem({ code: 'network-failed' }, open(distro));
    }

    show('port');
    await system.visorPortsFreed(window.closed);

    return open(distro);
  },
});

const start: Step = {
  run: async (setup) => {
    const { connect, wslInstalledAt } = await setup.saved.read();
    const state = await readWslState(setup.wsl);

    if (state.kind === 'distros') {
      const usable = state.distros.filter(({ wsl }) => wsl === 2).map(({ name }) => name);
      const [first, second] = usable;

      if (connect?.kind === 'distro' && usable.includes(connect.name)) return open(connect.name);

      return first && !second ? open(first) : chooseDistro();
    }

    if (state.kind === 'no-wsl') {
      return (await restartIsDue(setup)) ? restartToFinish() : needsWsl();
    }

    return wslInstalledAt === undefined ? askForUbuntu : addUbuntu;
  },
};

const startAsSaved: Step = {
  run: async (setup) => {
    const { connect } = await setup.saved.read();

    setup.window.show({ kind: 'opening' });

    if (connect?.kind !== 'visor') return start;

    const { url } = connect;

    const answers = await answersAsVisor(url, {
      signal: setup.window.closed,
      timeoutMs: ANSWER_MS,
      anyCertificate: true,
    });

    return answers ? { kind: 'visor', url } : anotherVisor(chooseDistro(), url, noAnswer(url));
  },
};

const virtualization = (failed: Step): Step => ({
  run: async (setup) => {
    if (await restartIsDue(setup)) return restartToFinish();

    const { action } = await ask(setup, { kind: 'virtualization' });

    if (action === 'another-visor') return anotherVisor(virtualization(failed));

    if (action === 'check-again') return failed;

    setup.openExternal(VIRTUALIZATION_GUIDE);

    return virtualization(failed);
  },
});

type Failure = { code: ProblemCode; detail?: string };

const problem = ({ code, detail }: Failure, failed: Step): Step => ({
  distro: failed.distro,
  run: async (setup) => {
    const { openExternal, window, wsl } = setup;
    const { distro = '' } = failed;
    const otherDistros = distro !== '' && (await hasOtherDistros(setup, distro).catch(() => false));
    const view = { kind: 'problem', code, distro, detail, otherDistros } as const;
    const { action } = await ask(setup, view);

    switch (action) {
      case 'another-visor':
        return anotherVisor(problem({ code, detail }, failed));
      case 'choose-distro':
        return chooseDistro();
      case 'get-update':
        openExternal(LATEST_RELEASE);

        return problem({ code, detail }, failed);
      case 'update-wsl':
        window.show({ ...view, busy: true });

        return updateWsl(wsl, window.closed).then(
          () => failed,
          (error: unknown) => {
            window.closed.throwIfAborted();

            return afterFailure(error, failed);
          },
        );
      default:
        window.show({ ...view, busy: true });

        return failed;
    }
  },
});

const afterFailure = (error: unknown, failed: Step): Next => {
  if (error instanceof Cancelled) return failed.back ?? 'closed';

  if (!(error instanceof WslProblem)) {
    const detail = error instanceof Error ? error.message : String(error);

    return problem({ code: 'unexpected', detail }, failed);
  }

  const { code, detail } = error;

  return code === 'virtualization-off' ? virtualization(failed) : problem({ code, detail }, failed);
};

const firstStep = (entry: SetupEntry): Step => {
  switch (entry.kind) {
    case 'start':
      return startAsSaved;
    case 'switch':
      return {
        run: async ({ window }) => {
          window.show({ kind: 'opening' });

          return chooseDistro();
        },
      };
    case 'network':
      return connectNetwork(entry.distro);
    case 'stopped':
      return problem({ code: 'stopped' }, open(entry.distro));
  }
};

const follow = async (setup: Setup, first: Step): Promise<Connection | 'closed'> => {
  let next: Next = first;

  while (next !== 'closed' && 'run' in next) {
    setup.window.closed.throwIfAborted();

    const step: Step = next;

    next = await step.run(setup).catch((error: unknown) => {
      setup.window.closed.throwIfAborted();

      return afterFailure(error, step);
    });
  }

  return next;
};

// oxlint-disable-next-line visor/comments -- the app quits as soon as setup answers `closed`, which would cut off a Visor still being stopped
export const runSetup = (entry: SetupEntry, window: SetupWindow, options: SetupOptions) => {
  let running: Promise<unknown> = Promise.resolve();

  const ended = () =>
    running.then(
      () => 'closed' as const,
      () => 'closed' as const,
    );

  const setup = {
    ...options,
    window,
    inUse: 'from' in entry ? entry.from : undefined,
    started: (work: Promise<unknown>) => {
      running = work;
    },
  };

  return Promise.race([
    follow(setup, firstStep(entry)).catch((error: unknown) => {
      if (window.closed.aborted) return ended();

      throw error;
    }),
    new Promise<'closed'>((resolve) => {
      window.closed.addEventListener('abort', () => resolve(ended()), { once: true });
    }),
  ]);
};
