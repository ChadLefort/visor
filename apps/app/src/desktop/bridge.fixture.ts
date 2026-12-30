import type { DesktopBrowserBridge, HostCapabilities } from './interactions';

export const hostCapabilities = (
  capabilities: Partial<HostCapabilities> = {},
): HostCapabilities => ({
  notifications: true,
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
  capabilities: { notifications: false },
  instances: [],
  switchInstance: () => {},
  notify: () => false,
  dismissNotification: () => {},
  requestNotificationPermission: async () => 'unavailable',
  onNavigate: () => () => {},
  clearBrowser: () => {},
  ...bridge,
});
