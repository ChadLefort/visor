import type { DesktopBrowserBridge, HostCapabilities } from './interactions';

export const hostCapabilities = (
  capabilities: Partial<HostCapabilities> = {},
): HostCapabilities => ({
  notifications: true,
  windowLook: false,
  frame: false,
  windowControls: false,
  chooseFolder: true,
  popups: true,
  pane: true,
  working: false,
  background: true,
  connectNetwork: false,
  ...capabilities,
});

export const fakeDesktopBridge = (
  bridge: Partial<DesktopBrowserBridge> = {},
): DesktopBrowserBridge => ({
  capabilities: { notifications: false, windowLook: false, frame: false },
  instances: [],
  switchInstance: () => {},
  notify: () => false,
  dismissNotification: () => {},
  requestNotificationPermission: async () => 'unavailable',
  onNavigate: () => () => {},
  onMenu: () => () => {},
  placeButtons: () => {},
  setMenuKeys: () => {},
  setMenuViews: () => {},
  requestWindowLook: () => {},
  onWindowLook: () => () => {},
  clearBrowser: () => {},
  ...bridge,
});
