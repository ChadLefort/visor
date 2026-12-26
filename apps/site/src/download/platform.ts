export type Platform = 'mac' | 'windows' | 'deb' | 'rpm' | 'arch' | 'other';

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
