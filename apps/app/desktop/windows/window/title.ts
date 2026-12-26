import { APP_NAME } from '@visor/shared/build/desktop-runtime';

export const wslLabel = (distro: string) => `WSL: ${distro}`;

export const windowTitle = (distro: string | undefined) =>
  distro === undefined ? APP_NAME : `${APP_NAME} - ${wslLabel(distro)}`;
