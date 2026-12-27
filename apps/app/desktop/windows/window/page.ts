import type { InstanceIcon } from '@visor/shared/link/instances';

import { desktopEditorPreload } from '~/desktop/editor-preload';
import type { DesktopBridgeTokens } from '~/desktop/host-bridge';
import { desktopInstances, readDesktopInstances } from '~/desktop/instances';
import { desktopInteractionPreload } from '~/desktop/interaction-preload';
import type { DesktopInstance, HostCapabilities } from '~/desktop/interactions';
import { desktopSessionPreload } from '~/desktop/session-handoff';

import type { Connection } from '../setup/flow';
import { windowTitle, wslLabel } from './title';

const CAPABILITIES: HostCapabilities = {
  notifications: true,
  windowLook: false,
  frame: false,
  windowControls: true,
  chooseFolder: false,
  popups: false,
  pane: false,
  working: true,
  background: false,
  connectNetwork: false,
};

const DISTRO_ICONS = ['ubuntu', 'debian', 'fedora', 'arch', 'nixos'] as const;

const distroIcon = (distro: string): InstanceIcon =>
  DISTRO_ICONS.find((icon) => distro.toLowerCase().startsWith(icon)) ?? 'linux';

type AppPage = {
  title: string;
  url: string;
  home: string;
  instances: readonly DesktopInstance[];
  readInstances: () => Promise<readonly DesktopInstance[]>;
  preload: string;
  linkedPreload: (instances: readonly DesktopInstance[]) => string;
};

const wslPage = async (
  { visor, offersNetwork }: Extract<Connection, { kind: 'wsl' }>,
  tokens: DesktopBridgeTokens,
): Promise<AppPage> => {
  const { distro, origin, profile } = visor;

  const readInstances = async () => {
    const {
      name = wslLabel(distro),
      color,
      icon = distroIcon(distro),
      instances: linked,
    } = await readDesktopInstances(profile);

    return desktopInstances(origin, linked, { name, color, icon });
  };

  const instances = await readInstances();

  return {
    title: windowTitle(distro),
    url: `${origin}/`,
    home: origin,
    instances,
    readInstances,
    preload:
      desktopSessionPreload(origin) +
      desktopInteractionPreload(
        origin,
        tokens,
        { ...CAPABILITIES, connectNetwork: offersNetwork },
        instances,
      ) +
      desktopEditorPreload(origin, tokens, [origin]),
    linkedPreload: (listed) =>
      desktopInteractionPreload(origin, { switching: tokens.switching }, CAPABILITIES, listed),
  };
};

// oxlint-disable-next-line visor/comments -- browsers refuse to load anything from port 1
/** Stands in for the home a Visor on another computer isn't. No page can have this address. */
const NO_HOME = 'http://127.0.0.1:1';

const otherVisorPage = (url: string, { switching }: DesktopBridgeTokens): AppPage => {
  const instances = [{ name: new URL(url).host, url }];
  const preload = desktopInteractionPreload(NO_HOME, { switching }, CAPABILITIES, instances);

  return {
    title: windowTitle(undefined),
    url: `${url}/`,
    home: NO_HOME,
    instances,
    readInstances: async () => instances,
    preload,
    linkedPreload: () => preload,
  };
};

export const appPage = async (connection: Connection, tokens: DesktopBridgeTokens) =>
  connection.kind === 'wsl' ? wslPage(connection, tokens) : otherVisorPage(connection.url, tokens);
