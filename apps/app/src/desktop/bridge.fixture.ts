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

type FakeBridge = Partial<Omit<DesktopBrowserBridge, 'capabilities'>> & {
  capabilities?: Partial<DesktopBrowserBridge['capabilities']>;
};

export const fakeDesktopBridge = ({
  capabilities,
  ...bridge
}: FakeBridge = {}): DesktopBrowserBridge => ({
  capabilities: {
    notifications: false,
    windowControls: false,
    pane: true,
    background: true,
    ...capabilities,
  },
  instances: [],
  onInstances: () => () => {},
  switchInstance: () => {},
  reportPage: () => {},
  notify: () => false,
  clearBrowser: () => {},
  ...bridge,
});
