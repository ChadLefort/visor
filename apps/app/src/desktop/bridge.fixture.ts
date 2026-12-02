import type { DesktopBrowserBridge } from './interactions';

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
