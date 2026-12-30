import type { Instance } from '@visor/shared/link/instances';
import * as z from 'zod/mini';

import type { LaunchColors } from './launch-colors-schema';

const text = (max: number) => z.string().check(z.minLength(1), z.maxLength(max));

export const DesktopNotificationSchema = z.object({
  title: text(200),
  body: text(2000),
});

export type DesktopNotification = z.infer<typeof DesktopNotificationSchema>;

export type DesktopInstance = Readonly<Instance>;

export const WINDOW_CONTROLS = { width: 138, height: 52 } as const;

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
  windowControls: boolean;
  chooseFolder: boolean;
  popups: boolean;
  pane: boolean;
  working: boolean;
  background: boolean;
  connectNetwork: boolean;
}>;

export type DesktopBrowserBridge = {
  capabilities: Pick<HostCapabilities, 'notifications' | 'pane' | 'background' | 'windowControls'>;
  instances: readonly DesktopInstance[];
  onInstances: (listener: (instances: readonly DesktopInstance[]) => void) => () => void;
  instancesSaved?: () => void;
  switchInstance: (url: string, page?: string) => void;
  reportPage: (page: string) => void;
  notify: (notification: DesktopNotification) => boolean;
  setLaunchColors?: (colors: LaunchColors) => void;
  restartBackend?: (options?: { confirm?: boolean }) => void;
  stopBackend?: () => void;
  quit?: () => void;
  connectNetwork?: () => void;
  clearBrowser: (partition: string) => void;
  chooseFolder?: () => Promise<string | undefined>;
  setWorking?: (count: number | null) => void;
};

export const BrowserPartitionSchema = z
  .string()
  .check(z.regex(/^persist:visor-[a-z0-9._-]{1,200}$/));

export const DirectoryRequestSchema = z.object({ id: z.int().check(z.positive()) });

export const WorkingSchema = z.nullable(z.int().check(z.nonnegative()));

export const PageReportSchema = z.object({
  origin: z.string().check(z.maxLength(2048)),
  page: z.string().check(z.maxLength(2048)),
});

declare global {
  interface Window {
    visorDesktop?: DesktopBrowserBridge;
  }
}
