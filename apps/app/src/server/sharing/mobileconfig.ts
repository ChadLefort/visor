import { createHash } from 'node:crypto';

import { touchIconPng } from '@visor/brand/image.node';
import { plainFingerprint } from '@visor/shared/certificates';

const xml = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

// The same profile installed again replaces itself rather than adding a second.
const uuid = (seed: string) => {
  const hex = createHash('sha256').update(seed).digest('hex');

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`.toUpperCase();
};

type Value = string | number | boolean | { data: Uint8Array };

const dict = (entries: Record<string, Value | string>, inner = '') =>
  `<dict>\n${Object.entries(entries)
    .map(([key, value]) => {
      const shown =
        typeof value === 'boolean'
          ? `<${value}/>`
          : typeof value === 'number'
            ? `<integer>${value}</integer>`
            : typeof value === 'string'
              ? `<string>${xml(value)}</string>`
              : `<data>${Buffer.from(value.data).toString('base64')}</data>`;

      return `<key>${xml(key)}</key>${shown}`;
    })
    .join('\n')}${inner}\n</dict>`;

export type ProfileInput = {
  /** The authority's certificate, DER. */
  der: Uint8Array;
  fingerprint: string;
  /** What iOS shows the profile and the certificate as, like "Visor on Lab Mac". */
  label: string;
  /** Where the home screen's Visor opens, the instance's HTTPS address. */
  url: string;
};

/**
 * An iOS configuration profile with Visor's authority, which the owner still has to install and
 * turn on full trust for in Settings, and a home screen web clip that opens Visor full screen.
 */
export const mobileconfig = ({ der, fingerprint, label, url }: ProfileInput) => {
  const id = plainFingerprint(fingerprint).slice(0, 16);

  const authority = dict({
    PayloadCertificateFileName: 'visor.cer',
    PayloadContent: { data: der },
    PayloadDisplayName: label,
    PayloadIdentifier: `dev.visor.authority.${id}`,
    PayloadType: 'com.apple.security.root',
    PayloadUUID: uuid(`authority ${id}`),
    PayloadVersion: 1,
  });

  const webClip = dict({
    FullScreen: true,
    // Without its own picture iOS draws the shortcut blank; this is the web app's home screen icon.
    Icon: { data: touchIconPng() },
    IsRemovable: true,
    Label: 'Visor',
    URL: url,
    PayloadDisplayName: 'Visor',
    PayloadIdentifier: `dev.visor.webclip.${id}`,
    PayloadType: 'com.apple.webClip.managed',
    PayloadUUID: uuid(`webclip ${id} ${url}`),
    PayloadVersion: 1,
  });

  const profile = dict(
    {
      PayloadDisplayName: label,
      PayloadDescription:
        'Lets this device open Visor over HTTPS on your home network, and adds it to the home screen.',
      PayloadIdentifier: `dev.visor.phone.${id}`,
      PayloadRemovalDisallowed: false,
      PayloadType: 'Configuration',
      PayloadUUID: uuid(`profile ${id}`),
      PayloadVersion: 1,
    },
    `\n<key>PayloadContent</key><array>${authority}${webClip}</array>`,
  );

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
${profile}
</plist>
`;
};
