import * as z from 'zod/mini';

// oxlint-disable-next-line visor/comments -- signature is not verified, so claims are untrusted
/**
 * A JWT's payload checked against `schema`, or undefined when it doesn't fit. The signature isn't
 * checked, so this only reads a token Visor was handed, never one it trusts.
 */
export const jwtClaims = <S extends z.core.$ZodType>(token: string, schema: S) => {
  try {
    const parsed = z.safeParse(
      schema,
      JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')),
    );

    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
};
