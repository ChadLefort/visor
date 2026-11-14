export const decodeJwtPayload = (token: string): Record<string, unknown> | null => {
  const parts = token.split('.');

  if (parts.length < 2) return null;

  const payloadPart = parts[1];

  if (!payloadPart) return null;

  try {
    const payload = payloadPart.replace(/-/g, '+').replace(/_/g, '/');
    const padded = `${payload}${'='.repeat((4 - (payload.length % 4)) % 4)}`;

    return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as Record<string, unknown>;
  } catch {
    // Malformed JWT metadata cannot supply account details.

    return null;
  }
};
