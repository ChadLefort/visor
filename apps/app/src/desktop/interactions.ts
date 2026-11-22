import type { LaunchColors } from '@visor/shared/appearance/launch-colors';
import type { WindowLook } from '@visor/shared/appearance/window-look';
import type { Instance } from '@visor/shared/instances';
import { isReminderPath } from '@visor/shared/needs-you-calendar';
import type { ViewId } from '@visor/shared/views';
import * as z from 'zod/mini';

import type { MacPermissionAction } from './mac-permissions';
import type { DesktopMenuAction, MenuKeys } from './menu';

const text = (max: number) => z.string().check(z.minLength(1), z.maxLength(max));

// Native ids carry the notice id, which the notifier helper hands back when one is clicked. A
// notice opens its ticket or chat, or a reminder's event in Calendar or todo in Todos.
export const DesktopNotificationSchema = z.object({
  id: text(400),
  title: text(200),
  body: text(2000),
  target: z.union([
    z.object({ ticket: text(200).check(z.regex(/^[A-Za-z0-9_-]+$/)) }),
    z.object({ path: text(1000).check(z.refine(isReminderPath)) }),
  ]),
});

export type DesktopNotification = z.infer<typeof DesktopNotificationSchema>;

export type DesktopNavigationTarget = DesktopNotification['target'];

export type DesktopNotificationPermission = 'granted' | 'denied' | 'not-requested' | 'unavailable';

export type DesktopInstance = Readonly<Instance>;

/** Where the window's buttons sit: the sidebar's heading, or the top bar beside the collapsed rail. */
export const FrameButtonsSchema = z.enum(['heading', 'rail']);

export type DesktopFrameButtons = z.infer<typeof FrameButtonsSchema>;

// The close button's top left corner in the window. In the sidebar's heading the buttons centre on
// its Visor mark row, in line with its left edge; beside the collapsed rail they move up into the top
// bar, 20px past the rail's 61px. desktop-frame.css's --frame-buttons and --frame-left leave room
// for them at these spots, so change both together.
export const FRAME_BUTTONS = { heading: { x: 20, y: 28 }, rail: { x: 81, y: 19 } } as const;

export type DesktopBrowserBridge = {
  /** What this window can do: notifications, and a see-through, blurred window (macOS only). */
  /**
   * `frame`: the window has no title bar of its own, so the page draws its top edge under the
   * window's buttons, as on macOS; Linux keeps the system's title bar.
   */
  capabilities: Readonly<{ notifications: boolean; windowLook: boolean; frame: boolean }>;
  /** This Mac's backend first, then the other instances the window can switch to. */
  instances: readonly DesktopInstance[];
  /** Opens another instance, at a linked sign-in when one is given. */
  switchInstance: (url: string, page?: string) => void;
  notify: (notification: DesktopNotification) => boolean;
  requestNotificationPermission: () => Promise<DesktopNotificationPermission>;
  /** Read-only OS status; never prompts or changes the notification preference. */
  notificationPermission?: () => Promise<DesktopNotificationPermission>;
  /** Guided permission actions, only on this Mac's own page in the Mac app. */
  macPermission?: (action: MacPermissionAction) => Promise<void>;
  dismissNotification: (id: string) => void;
  onNavigate: (listener: (target: DesktopNavigationTarget) => void) => () => void;
  /** Items picked from the native menus. */
  onMenu: (listener: (action: DesktopMenuAction) => void) => () => void;
  placeButtons: (spot: DesktopFrameButtons) => void;
  setMenuKeys: (keys: MenuKeys) => void;
  /** Sets the views the Go menu lists. */
  setMenuViews: (views: ViewId[]) => void;
  /** Asks for the window's look, which arrives through `onWindowLook`. */
  requestWindowLook: () => void;
  onWindowLook: (listener: (look: WindowLook) => void) => () => void;
  /** Changes and saves the window's look. Only this Mac's pages have it. */
  setWindowLook?: (look: WindowLook) => void;
  /** Keeps the drawn theme's colors for the window's next launch. Only this Mac's pages have it. */
  setLaunchColors?: (colors: LaunchColors) => void;
  /**
   * Restarts this Mac's backend once the owner confirms, or straight away for a step they already
   * chose, like finishing setup. Only this Mac's pages have it.
   */
  restartBackend?: (options?: { confirm?: boolean }) => void;
  /** Asks to stop this Mac's backend, after the owner confirms. Only this Mac's pages have it. */
  stopBackend?: () => void;
  /** Clears a removed ticket's browser profile: its sign-ins and storage. */
  clearBrowser: (partition: string) => void;
  /**
   * Asks the owner for a folder in the system's dialog, for a chat to work in; nothing when they
   * cancel. The backend still checks it. Only this Mac's pages have it.
   */
  chooseFolder?: () => Promise<string | undefined>;
  /**
   * Where this Mac is in the link, for the browser pane of the instance the window shows; nothing
   * when this Mac doesn't lend it. Only other instances' pages have it.
   */
  paneHost?: () => Promise<string | undefined>;
};

export const FolderRequestSchema = z.object({ id: z.int().check(z.positive()) });

/** The page names its own origin, and only a page still at that origin hears the answer. */
export const PaneHostRequestSchema = z.object({
  id: z.int().check(z.positive()),
  origin: z.string().check(z.maxLength(2048)),
});

declare global {
  interface Window {
    visorDesktop?: DesktopBrowserBridge;
  }
}
