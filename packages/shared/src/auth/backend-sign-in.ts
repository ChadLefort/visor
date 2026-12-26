import * as z from 'zod/mini';

export const LOCAL_LAUNCH_PATH = '/api/auth/local-launch';

export const SIGN_IN_CLAIM_MS = 30_000;

export const BackendSignInSchema = z.object({
  origin: z.url(),
  claim: z.string().check(z.minLength(1)),
});

export type BackendSignIn = z.infer<typeof BackendSignInSchema>;
