import type { Connection, SetupEntry } from '../setup/flow';
import type { VisorInWsl } from '../wsl/connect';
import type { TrayAction, TrayState } from './tray';

type Window = { reveal: () => void; close: () => void };

export type StopReason = 'stop' | 'restart' | 'switch';

export type AppRequests = {
  shown: () => void;
  closed: () => void;
  working: (count: number | undefined) => void;
  restart: (confirmed: boolean) => void;
  stop: () => void;
  quit: () => void;
  connectNetwork: () => void;
};

type SessionOptions = {
  openSetup: (entry: SetupEntry) => Window & { result: Promise<Connection | 'closed'> };
  openApp: (connection: Connection, requests: AppRequests) => Promise<Window>;
  confirmStop: (reason: StopReason, distro: string, working?: number) => Promise<boolean>;
  reportStopFailure: (error: unknown) => void;
  showTray: (state: TrayState | undefined) => void;
  prepareUpdate: (visor: VisorInWsl) => Promise<(() => Promise<void>) | undefined>;
  quit: () => void;
};

type Current = { connection: Connection; app: Window; working?: number };

const trayState = ({ connection, working }: Current): TrayState =>
  connection.kind === 'wsl'
    ? { kind: 'wsl', distro: connection.visor.distro, working }
    : { kind: 'visor', url: connection.url };

const createCurrent = ({ confirmStop, showTray }: SessionOptions) => {
  let current: Current | undefined;
  let stopping = false;

  const set = (next: Current | undefined) => {
    current = next;
    showTray(next && trayState(next));
  };

  const drop = () => {
    const left = current;

    set(undefined);
    left?.app.close();
  };

  const visor = () => (current?.connection.kind === 'wsl' ? current.connection.visor : undefined);

  const stop = async (reason: StopReason, confirmed: boolean) => {
    const running = visor();

    if (!running || stopping) return false;

    const { distro } = running;
    const working = current?.working;

    stopping = true;

    try {
      if (!confirmed && working !== 0) {
        // oxlint-disable-next-line visor/comments -- Electrobun centers a message box on the app's active window, and the tray has none
        current?.app.reveal();

        if (!(await confirmStop(reason, distro, working))) return false;
      }

      if (visor() !== running) return false;

      await running.stop();
    } finally {
      stopping = false;
    }

    drop();

    return true;
  };

  const leave = async (reason: StopReason, confirmed: boolean) => {
    if (visor()) return stop(reason, confirmed);

    drop();

    return true;
  };

  return {
    set,
    drop,
    visor,
    app: () => current?.app,
    is: (connection: Connection) => current?.connection === connection,
    setWorking: (working: number | undefined) => {
      if (current) set({ ...current, working });
    },
    stop,
    inUse: (reason: StopReason, confirmed: boolean) => ({
      distro: () => visor()?.distro,
      leave: () => leave(reason, confirmed),
    }),
  };
};

const BUSY = 'Visor on that PC was waiting for an answer. Look at it there, then update again.';

const createAppUpdate = (
  { prepareUpdate, reportStopFailure, quit }: SessionOptions,
  current: ReturnType<typeof createCurrent>,
  open: () => void,
) => {
  const update = async (visor: VisorInWsl) => {
    const install = await prepareUpdate(visor);

    if (current.visor() !== visor) return;

    if (!(await current.stop('restart', true))) throw new Error(BUSY);

    if (!install) {
      open();

      return;
    }

    await install();
    quit();
  };

  let running: Promise<void> | undefined;

  return (visor: VisorInWsl) => {
    running ??= update(visor)
      .catch(async (error: unknown) => {
        try {
          await visor.refuseUpdate(error instanceof Error ? error.message : String(error));
        } finally {
          if (!current.app()) open();
        }
      })
      .catch(reportStopFailure)
      .finally(() => {
        running = undefined;
      });
  };
};

export const createSession = (options: SessionOptions) => {
  const current = createCurrent(options);
  let setup: Window | undefined;

  const end = async (reason: 'stop' | 'restart', confirmed: boolean) => {
    const stopped = await current.stop(reason, confirmed).catch((error: unknown) => {
      options.reportStopFailure(error);

      return false;
    });

    if (!stopped) return;

    if (reason === 'stop') options.quit();
    else await open({ kind: 'start' });
  };

  const update = createAppUpdate(options, current, () => void open({ kind: 'start' }));

  const connected = async (connection: Connection, setupWindow: Window) => {
    const stop = () => void end('stop', false);

    const app = await options.openApp(connection, {
      shown: setupWindow.close,
      closed: () => {
        if (current.is(connection)) options.quit();
      },
      working: (count) => {
        if (current.is(connection)) current.setWorking(count);
      },
      restart: (confirmed) => void end('restart', confirmed),
      stop,
      quit: connection.kind === 'wsl' ? stop : options.quit,
      connectNetwork: () => connectNetwork(),
    });

    current.set({ connection, app });
    setup = undefined;

    if (connection.kind !== 'wsl') return;

    const { ended, distro } = connection.visor;

    connection.visor.onUpdateAsked(() => update(connection.visor));

    void ended.then(() => {
      if (!current.is(connection)) return;

      current.drop();
      setupWindow.close();

      if (!setup) void open({ kind: 'stopped', distro });
    });
  };

  const open = async (entry: SetupEntry) => {
    if (setup) {
      setup.reveal();

      return;
    }

    const opened = options.openSetup(entry);

    setup = opened;

    const result = await opened.result;

    if (result !== 'closed') {
      await connected(result, opened);

      return;
    }

    setup = undefined;
    opened.close();

    const app = current.app();

    if (app) app.reveal();
    else options.quit();
  };

  const connectNetwork = () => {
    const distro = current.visor()?.distro;

    if (distro) void open({ kind: 'network', distro, from: current.inUse('restart', true) });
  };

  const reveal = () => (setup ?? current.app())?.reveal();

  const choices: Record<TrayAction, () => void> = {
    open: reveal,
    switch: () => void open({ kind: 'switch', from: current.inUse('switch', false) }),
    stop: () => void end('stop', false),
    quit: options.quit,
  };

  return {
    start: () => open({ kind: 'start' }),
    reveal,
    choose: (action: TrayAction) => choices[action](),
  };
};
