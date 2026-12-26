import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { APP_NAME, BUNDLE_ID } from '@visor/shared/build/desktop-runtime';
import { Tray, Utils } from 'electrobun/main';

import { readLaunchColors, writeLaunchColors } from '~/desktop/launch-colors';
import { eventData } from '~/desktop/native-event';

import { ICON_FILE } from './package/layout';
import { runSetup } from './setup/flow';
import { openSetupWindow } from './setup/setup-window';
import { windowsSystem } from './system/system';
import { openAppWindow } from './window/app-window';
import { captionPainter } from './window/caption';
import { savedChoice } from './window/saved';
import { createSession } from './window/session';
import { isOnlyVisor } from './window/single';
import { stopPrompt } from './window/stop-prompt';
import { trayAction, trayMenu } from './window/tray';
import type { TrayState } from './window/tray';
import { createWsl } from './wsl/command';
import { LINUX_BUILD_FILE, LinuxBuildSchema } from './wsl/linux-build';
import { WslProblem } from './wsl/problem';

const resources = join(import.meta.dir, '..');
const { userData } = Utils.paths;
const { openExternal } = Utils;

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

const tell = (message: string, detail: string) =>
  Utils.showMessageBox({ type: 'error', title: APP_NAME, message, detail });

const fail = async (error: unknown) => {
  await tell('Visor ran into a problem and has to close.', reason(error));
  Utils.quit(1);
};

let session: ReturnType<typeof createSession> | undefined;

const createTray = (choose: (event: unknown) => void) => {
  let tray: Tray | undefined;
  let shown = '';

  const show = (state: TrayState | undefined) => {
    if (!state) {
      tray?.setVisible(false);

      return;
    }

    if (!tray) {
      tray = new Tray({ title: APP_NAME, image: join(resources, ICON_FILE) });
      tray.on('tray-clicked', choose);
    }

    const menu = trayMenu(state);
    const signature = JSON.stringify(menu);

    tray.setVisible(true);

    // oxlint-disable-next-line visor/comments -- Electrobun keeps every menu it was ever given
    // So only a menu that says something new is sent.
    if (signature === shown) return;

    shown = signature;
    tray.setMenu(menu);
  };

  return {
    show,
    // oxlint-disable-next-line visor/comments -- the taskbar loses every icon when Explorer restarts, and Electrobun doesn't add its own again
    /** Adds the icon again if it should be there. */
    putBack: () => {
      if (!tray?.visible) return;

      tray.setVisible(false);
      tray.setVisible(true);
    },
  };
};

const trayIcon = createTray((event) => {
  const action = trayAction(eventData(event)?.action);

  if (action) session?.choose(action);
});

const linuxBuild = async () => {
  try {
    return LinuxBuildSchema.parse(await Bun.file(join(resources, LINUX_BUILD_FILE)).json());
  } catch {
    throw new Error('Some of its files are missing. Install Visor again.');
  }
};

const openVisor = async () => {
  const build = await linuxBuild();
  const paintCaption = captionPainter(join(resources, ICON_FILE));
  let launchColors = await readLaunchColors(userData, 'dark');

  const setupOptions = {
    wsl: createWsl(),
    system: windowsSystem,
    saved: savedChoice(userData),
    build,
    downloads: join(userData, 'downloads'),
    launcher: join(dirname(process.execPath), 'launcher.exe'),
    openExternal,
  };

  return createSession({
    openSetup: (entry) => {
      const window = openSetupWindow(launchColors, paintCaption);

      return { ...window, result: runSetup(entry, window, setupOptions) };
    },
    openApp: (connection, requests) =>
      openAppWindow({
        connection,
        requests,
        userData,
        launchColors,
        paintCaption,
        saveLaunchColors: (colors) => {
          launchColors = colors;
          writeLaunchColors(userData, colors).catch((error: unknown) => {
            console.error('Visor could not keep its launch colors:', reason(error));
          });
        },
      }),
    confirmStop: async (why, distro, working) => {
      const { message, detail, button } = stopPrompt(why, distro, working);

      const { response } = await Utils.showMessageBox({
        type: 'warning',
        title: APP_NAME,
        message,
        detail,
        buttons: ['Cancel', button],
        cancelId: 0,
      });

      return response === 1;
    },
    reportStopFailure: (error) =>
      void tell(
        'Visor didn’t stop.',
        `It is still running, and so are its agents. ${error instanceof WslProblem ? (error.detail ?? '') : reason(error)}`,
      ),
    showTray: trayIcon.show,
    quit: () => Utils.quit(),
  });
};

process.on('unhandledRejection', (error) => void fail(error));

const address = `\\\\.\\pipe\\${BUNDLE_ID}-${Bun.hash(userData).toString(16)}`;

const run = async () => {
  await mkdir(userData, { recursive: true });

  const openedAgain = () => {
    session?.reveal();
    trayIcon.putBack();
  };

  if (await isOnlyVisor(address, openedAgain)) {
    session = await openVisor();
    await session.start();
  } else Utils.quit();
};

// oxlint-disable-next-line visor/comments -- an error at the top of a file ends Electrobun's worker and leaves an app without a window
await run().catch(fail);
