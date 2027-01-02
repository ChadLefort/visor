import type { Downloads } from './release';

export type Platform = 'mac' | 'windows' | 'deb' | 'rpm' | 'arch' | 'other';

export type Package = keyof Downloads;

export const INSTALL_WAYS = ['mac', 'windows', 'linux', 'terminal', 'agent'] as const;

export type InstallWay = (typeof INSTALL_WAYS)[number];

export const PACKAGES_OF = {
  mac: ['mac'],
  windows: ['windows'],
  linux: ['deb', 'rpm', 'arch'],
  terminal: ['terminalMac', 'terminalX64', 'terminalArm64'],
  agent: [],
} as const satisfies Record<InstallWay, readonly Package[]>;

export const OWN_PACKAGES: Record<Platform, readonly Package[]> = {
  mac: ['mac', 'terminalMac'],
  windows: ['windows', 'terminalX64'],
  deb: ['deb', 'terminalX64'],
  rpm: ['rpm', 'terminalX64'],
  arch: ['arch', 'terminalX64'],
  other: [],
};

/**
 * Which download fits this browser's system. Browsers say "Linux" but rarely which distribution, so
 * Linux defaults to the .deb unless the user agent names Fedora or an Arch family distro.
 */
export const detectPlatform = (userAgent: string, platform = ''): Platform => {
  const system = `${platform} ${userAgent}`;

  if (/iPhone|iPad|Android/i.test(system)) return 'other';

  if (/Mac/i.test(system)) return 'mac';

  if (/Windows/i.test(system)) return 'windows';

  if (!/Linux|X11/i.test(system)) return 'other';

  if (/Fedora|Red Hat/i.test(system)) return 'rpm';

  if (/Arch|Manjaro|EndeavourOS/i.test(system)) return 'arch';

  return 'deb';
};
