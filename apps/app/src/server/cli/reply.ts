import { ManagedReplySchema } from '@visor/shared/cli/managed-protocol';

export const readReply = (stdout: string) => {
  try {
    return ManagedReplySchema.parse(JSON.parse(stdout.trim().split('\n').at(-1) ?? ''));
  } catch {
    return undefined;
  }
};
