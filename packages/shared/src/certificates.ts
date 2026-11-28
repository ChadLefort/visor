/** The longest PEM certificate Visor takes from another instance, a frame or a stored row. */
export const PEM_MAX = 8192;

/**
 * A certificate's SHA-256 as frames, adverts and setup codes carry it: lowercase hex without the
 * colons Node's fingerprint256 has.
 */
export const plainFingerprint = (fingerprint: string) =>
  fingerprint.replaceAll(':', '').toLowerCase();

/** The start of a certificate's SHA-256 as lowercase hex, in fours, short enough to compare by eye. */
export const shortFingerprint = (sha256: string) =>
  sha256.slice(0, 16).match(/.{4}/g)?.join(' ') ?? '';
