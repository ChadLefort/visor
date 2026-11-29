export const PEM_MAX = 8192;

/**
 * A certificate's SHA-256 as frames, adverts and setup codes carry it: lowercase hex without the
 * colons Node's fingerprint256 has.
 */
export const plainFingerprint = (fingerprint: string) =>
  fingerprint.replaceAll(':', '').toLowerCase();

export const shortFingerprint = (sha256: string) =>
  sha256.slice(0, 16).match(/.{4}/g)?.join(' ') ?? '';
