import type { FrameAuthorities } from '@visor/frame-shared/wire/authorities';
import type { FrameDevice } from '@visor/frame-shared/wire/frame';
import { plainFingerprint } from '@visor/shared/sharing/certificates';

import { certificateFingerprint } from '~/server/sharing/authority';

import type { FrameAppReport } from './presence';

export type FrameAuthoritiesSource = () => Promise<FrameAuthorities>;

/** SHA-256 of a certificate's DER bytes, lowercase hex without separators, as the frame has it. */
export const authorityFingerprint = (pem: string) => plainFingerprint(certificateFingerprint(pem));

export const frameTrust = (
  { build, authorities }: FrameAppReport,
  current: readonly string[],
): FrameDevice['trust'] => {
  if (build === undefined || current.length === 0) return undefined;

  return authorities?.some((fingerprint) => current.includes(fingerprint))
    ? 'authority'
    : 'certificate';
};
