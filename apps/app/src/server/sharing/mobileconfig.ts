import { iconPng } from '@visor/brand/image.node';
import { plainFingerprint } from '@visor/shared/sharing/certificates';

import { uuidFrom } from '~/server/chats/chat-key';

// The same profile installed again replaces itself rather than adding a second.
const uuid = (seed: string) => uuidFrom(seed).toUpperCase();

export type ProfileInput = {
  der: Uint8Array;
  fingerprint: string;
  label: string;
  url: string;
};

export const mobileconfig = async ({ der, fingerprint, label, url }: ProfileInput) => {
  const { build } = await import('plist');
  const id = plainFingerprint(fingerprint).slice(0, 16);

  const authority = {
    PayloadCertificateFileName: 'visor.cer',
    PayloadContent: der,
    PayloadDisplayName: label,
    PayloadIdentifier: `dev.visor.authority.${id}`,
    PayloadType: 'com.apple.security.root',
    PayloadUUID: uuid(`authority ${id}`),
    PayloadVersion: 1,
  };

  const webClip = {
    FullScreen: true,
    Icon: iconPng(180),
    IsRemovable: true,
    Label: 'Visor',
    URL: url,
    PayloadDisplayName: 'Visor',
    PayloadIdentifier: `dev.visor.webclip.${id}`,
    PayloadType: 'com.apple.webClip.managed',
    PayloadUUID: uuid(`webclip ${id} ${url}`),
    PayloadVersion: 1,
  };

  return build({
    PayloadDisplayName: label,
    PayloadDescription:
      'Lets this device open Visor over HTTPS on your home network, and adds it to the home screen.',
    PayloadIdentifier: `dev.visor.phone.${id}`,
    PayloadRemovalDisallowed: false,
    PayloadType: 'Configuration',
    PayloadUUID: uuid(`profile ${id}`),
    PayloadVersion: 1,
    PayloadContent: [authority, webClip],
  });
};
