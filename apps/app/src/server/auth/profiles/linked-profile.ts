import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import type { OwnedStore } from '~/server/database/owned-store';

import type { createOwnerPhoto } from '../owner-photo';
import {
  readPasswordChanged,
  readPasswordHash,
  storePasswordHash,
} from '../passwords/password-hash';
import type { OwnerPrincipal } from '../principal';

type LinkedProfileInput = {
  store: OwnedStore;
  principal: OwnerPrincipal;
  rename: (name: string) => Promise<unknown>;
  photo: ReturnType<typeof createOwnerPhoto>;
  onSignedOut: () => void;
};

// A password hash in the scrypt form Better Auth keeps, so a pasted value can't be anything else,
// and when the owner last changed it, which a password only set, never changed, has none.
const LinkedPasswordSchema = z.strictObject({
  hash: z.string().regex(/^[0-9a-f]{32}:[0-9a-f]{128}$/),
  changed: z.optional(z.number()),
});

const readLinkedPassword = (store: OwnedStore, ownerId: string) => {
  const hash = readPasswordHash(store, ownerId);
  const changed = readPasswordChanged(store);

  return hash ? { hash, ...(changed === undefined ? {} : { changed }) } : undefined;
};

export const linkedProfileFields = ({
  store,
  principal,
  rename,
  photo,
  onSignedOut,
}: LinkedProfileInput) => ({
  name: {
    read: async () => principal.name,
    write: async (value: unknown) => {
      if (typeof value !== 'string') {
        throw new WorkflowControlError('invalid-request', 'A linked name has to be text.');
      }

      await rename(value);
    },
  },
  photo: {
    read: async () => {
      const saved = await photo.read();

      return saved ? Buffer.from(saved.bytes).toString('base64') : undefined;
    },
    write: async (value: unknown) => {
      if (value === null) await photo.remove();
      else if (typeof value === 'string') await photo.write(Buffer.from(value, 'base64'));
      else {
        throw new WorkflowControlError('invalid-request', 'A linked photo has to be base64 text.');
      }
    },
  },
  password: {
    read: async () => store.access.run(async () => readLinkedPassword(store, principal.id)),
    // Joining takes the group's password in place of this one's without signing anyone out, as does
    // the same password again. Only a change the owner made elsewhere signs out here what it did
    // there.
    write: async (value: unknown, replaced?: unknown) => {
      const password = LinkedPasswordSchema.safeParse(value);

      if (!password.success) {
        throw new WorkflowControlError('invalid-request', 'A linked password has to be a hash.');
      }

      const { hash, changed } = password.data;
      const before = LinkedPasswordSchema.safeParse(replaced).data;

      const signOut = before !== undefined && changed !== undefined && changed !== before.changed;

      await store.access.run(async () => {
        storePasswordHash(store, principal.id, hash, { at: changed, signOut });

        if (signOut) onSignedOut();
      });
    },
  },
});
