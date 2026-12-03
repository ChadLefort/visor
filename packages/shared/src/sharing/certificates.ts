export const PEM_MAX = 8192;

export const plainFingerprint = (fingerprint: string) =>
  fingerprint.replaceAll(':', '').toLowerCase();

export const shortFingerprint = (sha256: string) =>
  sha256.slice(0, 16).match(/.{4}/g)?.join(' ') ?? '';
