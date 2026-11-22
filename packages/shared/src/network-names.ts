/** The longest DNS label, which is all an mDNS `.local` name may be before `.local`. */
export const LABEL_MAX = 63;

/** What comes before the short name the owner picks, and after it. */
export const NAME_PREFIX = 'visor-';

export const LOCAL_SUFFIX = '.local';

/** The longest short name, so `visor-<short>` still fits one label. */
export const SHORT_NAME_MAX = LABEL_MAX - NAME_PREFIX.length;

/**
 * The part of this instance's network name the owner picks, between `visor-` and `.local`: lower
 * case letters, numbers and dashes, so the whole name stays one mDNS label.
 */
export const SHORT_NAME = new RegExp(`^[a-z0-9](?:[a-z0-9-]{0,${SHORT_NAME_MAX - 2}}[a-z0-9])?$`);

/** The `.local` name a short name advertises, like `visor-lab.local`. */
export const networkHostname = (short: string) => `${NAME_PREFIX}${short}${LOCAL_SUFFIX}`;

/** The short name in a `visor-<short>.local` name, or undefined for any other name. */
export const shortNameOf = (hostname: string) => {
  const short =
    hostname.startsWith(NAME_PREFIX) && hostname.endsWith(LOCAL_SUFFIX)
      ? hostname.slice(NAME_PREFIX.length, -LOCAL_SUFFIX.length)
      : '';

  return SHORT_NAME.test(short) ? short : undefined;
};

/** Whether a hostname is an mDNS `.local` one, which only Visor's own authorities may vouch for. */
export const isLocalHostname = (hostname: string) => hostname.endsWith(LOCAL_SUFFIX);

/** A `.local` name without `.local`, like `visor-lab`. */
export const localLabel = (hostname: string) =>
  isLocalHostname(hostname) ? hostname.slice(0, -LOCAL_SUFFIX.length) : hostname;

/** The host an instance's address names, like `visor-lab.local`. */
export const hostnameOf = (url: string) => new URL(url).hostname;

/** The DNS-SD service other Visors browse for, beside the plain HTTPS one. */
export const VISOR_SERVICE = '_visor._tcp';

export const HTTPS_SERVICE = '_https._tcp';

/** A short name made from an instance's name, like `mini` from Mac Mini, or empty when none fits. */
export const shortNameFrom = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/^mac\s+/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, SHORT_NAME_MAX)
    .replace(/-+$/, '');
