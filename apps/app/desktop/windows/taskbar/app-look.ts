import { APP_NAME, BUNDLE_ID } from '@visor/shared/build/desktop-runtime';

import { createThemeIcon } from '../icon/theme-icon';
import { createWindowFinisher } from '../window/native';
import { openShell } from './shell';
import { dressShortcuts } from './shortcuts';

type AppLookOptions = {
  folder: string;
  launcher: string;
  packagedIcon: string;
  setTrayIcon: (icon: string) => void;
};

const report = (error: unknown) =>
  console.error('Visor could not change its icon:', error instanceof Error ? error.message : error);

export const createAppLook = ({ folder, launcher, packagedIcon, setTrayIcon }: AppLookOptions) => {
  const shell = openShell();
  const app = { id: BUNDLE_ID, name: APP_NAME, launcher };

  const windows = createWindowFinisher((window, icon) => {
    try {
      shell.identifyWindow(window, app, icon);
    } catch (error) {
      report(error);
    }
  }, packagedIcon);

  const themeIcon = createThemeIcon({
    folder,
    report,
    wear: async (icons, redrawn) => {
      windows.setIcon(icons.app);
      setTrayIcon(icons.tray);
      await dressShortcuts(shell, app, icons.app);

      if (redrawn) shell.redrawIcon(icons.app);
    },
  });

  return { finishWindow: windows.finish, wearNow: themeIcon.now, wearSoon: themeIcon.soon };
};
