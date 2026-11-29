import { CodeLspUnavailableSchema } from '@visor/shared/code/code';

import { lspServerOf, NO_SERVER } from './language';

const reasons = new Map<string, string>();

export const noteServerReason = (server: string, reason?: string) => {
  if (reason) reasons.set(server, reason);
  else reasons.delete(server);
};

export const reasonIn = (data: string) => {
  try {
    const parsed = CodeLspUnavailableSchema.safeParse(JSON.parse(data));

    return parsed.success ? parsed.data.reason : undefined;
  } catch {
    return undefined;
  }
};

export const explainNoServer = (path: string, message: string) => {
  if (message !== NO_SERVER) return message;

  const server = lspServerOf(path);

  return (server && reasons.get(server)) || message;
};
