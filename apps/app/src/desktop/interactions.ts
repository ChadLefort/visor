import type { WindowLook } from '@visor/shared/appearance/window-look';
import type { Instance } from '@visor/shared/link/instances';
import type { ViewId } from '@visor/shared/navigation/views';
import { isNoticePath } from '@visor/shared/notifications/notices';
import * as z from 'zod/mini';

import type { LaunchColors } from './launch-colors-schema';
import type { MacPermissionAction } from './mac-permissions';
import type { DesktopMenuAction, MenuKeys } from './menu';

const text = (max: number) => z.string().check(z.minLength(1), z.maxLength(max));

export const DesktopNotificationSchema = z.object({
  id: text(400),
  title: text(200),
  body: text(2000),
  target: z.object({
    path: text(1000).check(z.refine(isNoticePath)),
    instance: z.optional(text(500)),
  }),
});

export type DesktopNotification = z.infer<typeof DesktopNotificationSchema>;

export type DesktopNavigationTarget = DesktopNotification['target'] & { id?: string };

export type DesktopNotificationPermission = 'granted' | 'denied' | 'not-requested' | 'unavailable';

export type DesktopInstance = Readonly<Instance>;

export const FrameButtonsSchema = z.enum(['heading', 'rail']);

export type DesktopFrameButtons = z.infer<typeof FrameButtonsSchema>;

// The close button's top left corner in the window. In the sidebar's heading the buttons centre on
// its Visor mark row, in line with its left edge; beside the collapsed rail they move up into the top
// bar, 20px past the rail's 61px. desktop-frame.css's --frame-buttons and --frame-left leave room
// for them at these spots, so change both together.
export const FRAME_BUTTONS = { heading: { x: 20, y: 28 }, rail: { x: 81, y: 19 } } as const;

export const WINDOW_CONTROLS = { width: 138, height: 52 } as const;

export type DesktopSwitchStatus =
  | { kind: 'switching'; url: string; name?: string }
  | { kind: 'idle' }
  | { kind: 'failed'; name: string };

// oxlint-disable-next-line visor/comments -- what Electrobun can do differs by operating system
/**
 * What the app around a page can do. `windowControls`: it draws the window's buttons over the page's
 * top right corner. `chooseFolder`: its folder dialog gives paths the backend can use. `popups`: it
 * hears when a page opens a new window. `pane`: it can draw the inline browser. `working`: it shows
 * how many agents work. `background`: the backend keeps running after the app quits, and can start
 * at login. `connectNetwork`: it can put the backend on the network, where it isn't yet.
 */
export type HostCapabilities = Readonly<{
  notifications: boolean;
  windowLook: boolean;
  frame: boolean;
  windowControls: boolean;
  chooseFolder: boolean;
  popups: boolean;
  pane: boolean;
  working: boolean;
  background: boolean;
  connectNetwork: boolean;
}>;

export type DesktopBrowserBridge = {
  // oxlint-disable-next-line visor/comments -- where macOS puts a window's buttons
  /** `frame`: the page draws its top edge under macOS's window buttons, over its top left corner. */
  capabilities: Pick<HostCapabilities, 'notifications' | 'windowLook' | 'frame'> &
    // oxlint-disable-next-line visor/comments -- an installed desktop app older than the page sends none
    /** Missing from an older desktop app, which has a pane and a background, and a title bar. */
    Partial<Pick<HostCapabilities, 'pane' | 'background' | 'windowControls'>>;
  instances: readonly DesktopInstance[];
  /** Optional because an older desktop app bridge around a newer instance's page has none. */
  onInstances?: (listener: (instances: readonly DesktopInstance[]) => void) => () => void;
  switchInstance: (url: string, page?: string) => void;
  reportPage?: (page: string) => void;
  onSwitchStatus?: (listener: (status: DesktopSwitchStatus) => void) => () => void;
  notify: (notification: DesktopNotification) => boolean;
  dismissNotification: (id: string) => void;
  requestNotificationPermission: () => Promise<DesktopNotificationPermission>;
  /** Read-only OS status; never prompts or changes the notification preference. */
  notificationPermission?: () => Promise<DesktopNotificationPermission>;
  macPermission?: (action: MacPermissionAction) => Promise<void>;
  onNavigate: (listener: (target: DesktopNavigationTarget) => void) => () => void;
  onNoticesDone?: (listener: (ids: string[]) => void) => () => void;
  onMenu: (listener: (action: DesktopMenuAction) => void) => () => void;
  placeButtons: (spot: DesktopFrameButtons) => void;
  setMenuKeys: (keys: MenuKeys) => void;
  setMenuViews: (views: ViewId[]) => void;
  requestWindowLook: () => void;
  onWindowLook: (listener: (look: WindowLook) => void) => () => void;
  setWindowLook?: (look: WindowLook) => void;
  setLaunchColors?: (colors: LaunchColors) => void;
  restartBackend?: (options?: { confirm?: boolean }) => void;
  stopBackend?: () => void;
  quit?: () => void;
  connectNetwork?: () => void;
  clearBrowser: (partition: string) => void;
  chooseFolder?: () => Promise<string | undefined>;
  setWorking?: (count: number | null) => void;
  paneHost?: () => Promise<string | undefined>;
};

export const DirectoryRequestSchema = z.object({ id: z.int().check(z.positive()) });

export const WorkingSchema = z.nullable(z.int().check(z.nonnegative()));

export const PaneHostRequestSchema = z.object({
  id: z.int().check(z.positive()),
  origin: z.string().check(z.maxLength(2048)),
});

export const PageReportSchema = z.object({
  origin: z.string().check(z.maxLength(2048)),
  page: z.string().check(z.maxLength(2048)),
});

declare global {
  interface Window {
    visorDesktop?: DesktopBrowserBridge;
  }
}
