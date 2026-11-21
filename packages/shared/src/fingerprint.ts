/**
 * A certificate's SHA-256 as frames, adverts and setup codes carry it: lowercase hex without the
 * colons Node's fingerprint256 has.
 */
export const plainFingerprint = (fingerprint: string) =>
  fingerprint.replaceAll(':', '').toLowerCase();
