/** The longest DNS label, which is all an mDNS `.local` name may be before `.local`. */
export const LABEL_MAX = 63;

const PREFIX = 'visor-';

/** The longest short name, so `visor-<short>` still fits one label. */
export const SHORT_NAME_MAX = LABEL_MAX - PREFIX.length;

/**
 * The part of this instance's network name the owner picks, between `visor-` and `.local`: lower
 * case letters, numbers and dashes, so the whole name stays one mDNS label.
 */
export const SHORT_NAME = new RegExp(`^[a-z0-9](?:[a-z0-9-]{0,${SHORT_NAME_MAX - 2}}[a-z0-9])?$`);

/** The `.local` name a short name advertises, like `visor-m3.local`. */
export const networkHostname = (short: string) => `${PREFIX}${short}.local`;

/** The short name in a `visor-<short>.local` name, or undefined for any other name. */
export const shortNameOf = (hostname: string) => {
  const short =
    hostname.startsWith(PREFIX) && hostname.endsWith('.local')
      ? hostname.slice(PREFIX.length, -'.local'.length)
      : '';

  return SHORT_NAME.test(short) ? short : undefined;
};

/** Whether a hostname is an mDNS `.local` one, which only Visor's own authorities may vouch for. */
export const isLocalHostname = (hostname: string) => hostname.endsWith('.local');

/** A `.local` name without `.local`, like `visor-m3`. */
export const localLabel = (hostname: string) => hostname.replace(/\.local$/, '');

/** The DNS-SD service other Visors browse for, beside the plain HTTPS one. */
export const VISOR_SERVICE = '_visor._tcp';

export const HTTPS_SERVICE = '_https._tcp';

/** A short name made from an instance's name, like `m3` from Mac M3, or empty when none fits. */
export const shortNameFrom = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/^mac\s+/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, SHORT_NAME_MAX)
    .replace(/-+$/, '');
