import { CodeLspUnavailableSchema } from '@visor/shared/code/code';

import { lspServerOf } from './language';

export const NO_SERVER = 'No language server for this file';

// Why each language has no server right now, as the backend said it. Only ever said when asked.
const reasons = new Map<string, string>();

export const noteServerReason = (server: string, reason?: string) => {
  if (reason) reasons.set(server, reason);
  else reasons.delete(server);
};

/** The reason in what the backend sent, which only a language it knows of has. */
export const reasonIn = (data: string) => {
  try {
    const parsed = CodeLspUnavailableSchema.safeParse(JSON.parse(data));

    return parsed.success ? parsed.data.reason : undefined;
  } catch {
    return undefined;
  }
};

/** What to tell the owner in place of the general answer, once the backend has said why. */
export const explainNoServer = (path: string, message: string) => {
  if (message !== NO_SERVER) return message;

  const server = lspServerOf(path);

  return (server && reasons.get(server)) || message;
};
