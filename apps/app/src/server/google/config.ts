import { type GoogleUpdate, GoogleUpdateSchema } from '@visor/shared/integrations/google';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import { readConnectorSecret } from '@/server/connectors/secrets';
import type { SecretRow } from '@/server/database/secret-rows';

/**
 * The agent's Google login, as `gws auth export --unmasked` prints it. It's never sent to the page
 * or to the model; it sits in the secrets table like the other connectors' tokens.
 */
export type GoogleCredentials = { clientId: string; clientSecret: string; refreshToken: string };

export type GoogleConfigStore = {
  read: () => Promise<GoogleCredentials | undefined>;
  write: (credentials: GoogleCredentials | undefined) => Promise<void>;
};

const credentialText = z.string().trim().min(1);

const StoredGoogleSchema = z.object({
  clientId: credentialText,
  clientSecret: credentialText,
  refreshToken: credentialText,
});

// The export as gws prints it, in either field spelling.
const PastedGoogleSchema = z
  .object({
    clientId: z.unknown().optional(),
    client_id: z.unknown().optional(),
    clientSecret: z.unknown().optional(),
    client_secret: z.unknown().optional(),
    refreshToken: z.unknown().optional(),
    refresh_token: z.unknown().optional(),
  })
  .transform((item) => ({
    clientId: item.clientId ?? item.client_id,
    clientSecret: item.clientSecret ?? item.client_secret,
    refreshToken: item.refreshToken ?? item.refresh_token,
  }))
  .pipe(StoredGoogleSchema);

export const createGoogleConfigStore = (row: SecretRow): GoogleConfigStore => ({
  read: () => readConnectorSecret(row, StoredGoogleSchema, undefined),
  write: (credentials) => row.write(credentials),
});

const parseJson = (value: string) => {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    // Malformed pasted JSON fails the update like any other bad paste.

    return undefined;
  }
};

const UPDATE_ERROR =
  'Paste what `gws auth export --unmasked` prints for the agent’s Google account: it has a client ID, client secret and refresh token.';

export const parseGoogleUpdate = (input: unknown) =>
  parseRequest(GoogleUpdateSchema, input, UPDATE_ERROR);

/** `credentials` is the pasted export; `remove` disconnects the account. */
export const applyGoogleUpdate = (input: GoogleUpdate): GoogleCredentials | undefined => {
  if ('remove' in input) return undefined;

  const credentials = PastedGoogleSchema.safeParse(parseJson(input.credentials));

  if (!credentials.success) throw new WorkflowControlError('invalid-request', UPDATE_ERROR);

  return credentials.data;
};
