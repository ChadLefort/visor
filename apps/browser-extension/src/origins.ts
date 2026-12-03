import { ExtensionOriginSchema } from '@visor/shared/browser/browser-extension';

export const visorOrigin = (value: string) => {
  if (!ExtensionOriginSchema.safeParse(value).success) {
    throw new Error('Choose an exact HTTPS Visor origin, or HTTP on loopback.');
  }

  return value;
};

export const permissionPattern = (value: string) => {
  const url = new URL(visorOrigin(value));

  // Chrome grants hosts, not ports; every probe still checks the exact origin.
  return `${url.protocol}//${url.hostname}/*`;
};
