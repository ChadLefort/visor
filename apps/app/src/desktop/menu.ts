import { desktopAppName } from '@visor/shared/build/desktop-runtime';
import { HELP_LINKS } from '@visor/shared/help/help-links';
import {
  bindingProblem,
  definition,
  keyActions,
  menuAccelerator,
} from '@visor/shared/navigation/keybindings';
import type { KeyAction } from '@visor/shared/navigation/keybindings';
import { offeredViews, ViewIdSchema, VIEWS } from '@visor/shared/navigation/views';
import type { ViewId } from '@visor/shared/navigation/views';
import { SHELL_COMMANDS } from '@visor/shared/navigation/web-shell';
import * as z from 'zod/mini';

import type { DesktopInstance } from './interactions';

export type DesktopMenuAction = { go: string } | { command: string };

export const HOST_ACTIONS = {
  quit: 'visor-quit',
  close: 'visor-close',
  stopBackend: 'visor-stop-backend',
  restartBackend: 'visor-restart-backend',
  fullscreen: 'visor-fullscreen',
  exitFullscreen: 'visor-exit-fullscreen',
  back: 'visor-back',
  forward: 'visor-forward',
} as const;

type MenuItem =
  | { type: 'separator' }
  | { label?: string; action?: string; role?: string; accelerator?: string; submenu?: MenuItem[] };

const MENU_ACTIONS = keyActions().filter((action) => definition(action).group === 'mac');

const usableKeys = (keys: Partial<Record<KeyAction, string>>) =>
  MENU_ACTIONS.every((action) => {
    const key = keys[action];

    return key === undefined || key === '' || !bindingProblem(action, key);
  });

export const MenuKeysSchema = z
  .partialRecord(z.enum(MENU_ACTIONS), z.string())
  .check(z.refine(usableKeys));

export type MenuKeys = z.infer<typeof MenuKeysSchema>;

export const MenuViewsSchema = z.array(ViewIdSchema).check(z.maxLength(VIEWS.length));

const accelerator = (keys: MenuKeys, action: KeyAction) => {
  const key = keys[action] ?? definition(action).keys[0];
  const native = key ? menuAccelerator(key) : undefined;

  return native ? { accelerator: native } : {};
};

// The page's own shortcuts for these only apply where it wants them, like ⌘E in a Markdown
// editor, so the menu lists them without taking the keys.
const COMMANDS = Object.values(SHELL_COMMANDS);

const PATHS = new Set<string>([...VIEWS.map(({ path }) => path), '/settings']);

const IDS = new Set<string>(COMMANDS.map(({ id }) => id));

const SEPARATOR = { type: 'separator' } as const;

const go = (path: string) => `go:${path}`;

const pageItems = (keys: MenuKeys, views: readonly ViewId[]): MenuItem[] => {
  const offered = new Set(views);

  return VIEWS.filter(({ id }) => offered.has(id)).map(({ title, path, action }) => ({
    label: title,
    action: go(path),
    ...accelerator(keys, action),
  }));
};

const instanceItems = (instances: readonly DesktopInstance[]): MenuItem[] =>
  instances.length > 1
    ? [
        SEPARATOR,
        ...instances.slice(0, 9).map((instance, index) => ({
          label: instance.name,
          action: `instance:${index}`,
          accelerator: `Option+Command+${index + 1}`,
        })),
      ]
    : [];

const appMenu = (keys: MenuKeys, name: string): MenuItem => ({
  label: name,
  submenu: [
    { role: 'about' },
    SEPARATOR,
    { label: 'Settings…', action: go('/settings'), ...accelerator(keys, 'mac.settings') },
    SEPARATOR,
    { label: 'Restart Backend…', action: HOST_ACTIONS.restartBackend },
    { label: 'Stop Backend…', action: HOST_ACTIONS.stopBackend },
    SEPARATOR,
    { role: 'hide', accelerator: 'h' },
    { role: 'hideOthers', accelerator: 'Option+Command+h' },
    { role: 'showAll' },
    SEPARATOR,
    { label: `Quit ${name}`, action: HOST_ACTIONS.quit, accelerator: 'q' },
  ],
});

const fileMenu = (keys: MenuKeys): MenuItem => ({
  label: 'File',
  submenu: [
    { label: 'New Chat', action: go('/chat'), ...accelerator(keys, 'mac.new-chat') },
    SEPARATOR,
    { label: 'Close Window', action: HOST_ACTIONS.close, accelerator: 'w' },
  ],
});

const EDIT_MENU: MenuItem = {
  label: 'Edit',
  submenu: [
    { role: 'undo' },
    { role: 'redo' },
    SEPARATOR,
    { role: 'cut' },
    { role: 'copy' },
    { role: 'paste' },
    { role: 'selectAll' },
  ],
};

const VIEW_MENU: MenuItem = {
  label: 'View',
  submenu: [
    ...COMMANDS.map(({ menuLabel: label, id }) => ({ label, action: `command:${id}` })),
    SEPARATOR,
    {
      label: 'Toggle Full Screen',
      action: HOST_ACTIONS.fullscreen,
      accelerator: 'Control+Command+f',
    },
    // The native parser treats a bare Escape as Command-Escape; '+' selects no modifiers.
    { label: 'Exit Full Screen', action: HOST_ACTIONS.exitFullscreen, accelerator: '+Escape' },
  ],
};

const goMenu = (
  instances: readonly DesktopInstance[],
  keys: MenuKeys,
  views: readonly ViewId[],
): MenuItem => ({
  label: 'Go',
  submenu: [
    { label: 'Back', action: HOST_ACTIONS.back, ...accelerator(keys, 'mac.back') },
    { label: 'Forward', action: HOST_ACTIONS.forward, ...accelerator(keys, 'mac.forward') },
    SEPARATOR,
    ...pageItems(keys, views),
    ...instanceItems(instances),
  ],
});

const WINDOW_MENU: MenuItem = {
  label: 'Window',
  submenu: [
    { role: 'minimize', accelerator: 'm' },
    { role: 'zoom' },
    SEPARATOR,
    { role: 'bringAllToFront' },
  ],
};

const HELP_MENU: MenuItem = {
  label: 'Help',
  submenu: HELP_LINKS.map(({ id, label }) => ({ label, action: `help:${id}` })),
};

export const desktopMenu = (
  instances: readonly DesktopInstance[] = [],
  keys: MenuKeys = {},
  views: readonly ViewId[] = offeredViews(),
  platform: string = process.platform,
): MenuItem[] => [
  appMenu(keys, desktopAppName(platform)),
  fileMenu(keys),
  EDIT_MENU,
  VIEW_MENU,
  goMenu(instances, keys, views),
  WINDOW_MENU,
  HELP_MENU,
];

export const menuAction = (action: unknown): DesktopMenuAction | undefined => {
  if (typeof action !== 'string') return undefined;

  const split = action.indexOf(':');
  const kind = action.slice(0, split);
  const value = action.slice(split + 1);

  if (kind === 'go' && PATHS.has(value)) return { go: value };

  if (kind === 'command' && IDS.has(value)) return { command: value };

  return undefined;
};

export const menuHelp = (action: unknown) =>
  HELP_LINKS.find(({ id }) => action === `help:${id}`)?.url;

export const menuInstance = (action: unknown, instances: readonly DesktopInstance[]) => {
  if (typeof action !== 'string' || !action.startsWith('instance:')) return undefined;

  return instances[Number(action.slice('instance:'.length))];
};
