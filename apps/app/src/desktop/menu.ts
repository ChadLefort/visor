import {
  bindingProblem,
  definition,
  type KeyAction,
  keyActions,
  menuAccelerator,
} from '@visor/shared/keybindings';
import { offeredViews, type ViewId, ViewIdSchema, VIEWS } from '@visor/shared/views';
import { SHELL_COMMANDS } from '@visor/shared/web-shell';
import * as z from 'zod/mini';

import type { DesktopInstance } from './interactions';

/** What a menu item asks the page to do: open a page, or run one of its registered commands. */
export type DesktopMenuAction = { go: string } | { command: string };

/** What the native host does itself rather than hand to the page. */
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

// An empty key turns a shortcut off; any other has to be one the item can take.
const usableKeys = (keys: Partial<Record<KeyAction, string>>) =>
  MENU_ACTIONS.every((action) => {
    const key = keys[action];

    return key === undefined || key === '' || !bindingProblem(action, key);
  });

export const MenuKeysSchema = z
  .partialRecord(z.enum(MENU_ACTIONS), z.string())
  .check(z.refine(usableKeys));

export type MenuKeys = z.infer<typeof MenuKeysSchema>;

/** The views the page offers now; the Go menu leaves out the rest. */
export const MenuViewsSchema = z.array(ViewIdSchema).check(z.maxLength(VIEWS.length));

// The owner's key for an item, or its default until the page has said.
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

// This Mac first, then the other instances, as the sidebar's switcher lists them.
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

const appMenu = (keys: MenuKeys): MenuItem => ({
  label: 'Visor',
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
    { label: 'Quit Visor', action: HOST_ACTIONS.quit, accelerator: 'q' },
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

export const desktopMenu = (
  instances: readonly DesktopInstance[] = [],
  keys: MenuKeys = {},
  views: readonly ViewId[] = offeredViews(),
): MenuItem[] => [
  appMenu(keys),
  fileMenu(keys),
  EDIT_MENU,
  VIEW_MENU,
  goMenu(instances, keys, views),
  WINDOW_MENU,
];

/** The page's part of a clicked item, or nothing for the ones the host handles itself. */
export const menuAction = (action: unknown): DesktopMenuAction | undefined => {
  if (typeof action !== 'string') return undefined;

  const split = action.indexOf(':');
  const kind = action.slice(0, split);
  const value = action.slice(split + 1);

  if (kind === 'go' && PATHS.has(value)) return { go: value };

  if (kind === 'command' && IDS.has(value)) return { command: value };

  return undefined;
};

export const menuInstance = (action: unknown, instances: readonly DesktopInstance[]) => {
  if (typeof action !== 'string' || !action.startsWith('instance:')) return undefined;

  return instances[Number(action.slice('instance:'.length))];
};
