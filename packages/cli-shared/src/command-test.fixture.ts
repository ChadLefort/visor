import { expect } from 'bun:test';

export const expectOkResult = <T>(
  result: { ok: true; data: T } | { ok: false; error: string },
): T => {
  expect(result.ok).toBe(true);

  if (!result.ok) throw new Error(result.error);

  return result.data;
};
