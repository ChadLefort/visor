import { EXTENSION_LOOPBACK_HOSTS } from '@visor/shared/browser/browser-extension';

export const HOST_PERMISSIONS = [
  ...EXTENSION_LOOPBACK_HOSTS.map((host) => `http://${host}/*`),
  'https://*/*',
];

export const permissionPattern = (value: string) => {
  const url = new URL(value);

  // Chrome grants hosts, not ports; every probe still checks the exact origin.
  return `${url.protocol}//${url.hostname}/*`;
};

export const hasHostAccess = (permissions: typeof chrome.permissions, origin: string) =>
  permissions.contains({ origins: [permissionPattern(origin)] });
