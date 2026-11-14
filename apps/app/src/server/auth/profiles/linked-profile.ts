import { randomBytes } from 'node:crypto';

import { WorkflowControlError } from '@visor/shared/responses';

import type { OwnedStore } from '@/server/database/owned-store';

import { hashKey } from '../key-hash';
import type { createOwnerPhoto } from '../owner-photo';
import { readPasswordHash, storePasswordHash } from '../passwords/password-hash';
import type { OwnerPrincipal } from '../principal';

const CLAIM_MS = 60_000;

/** One-time sign-ins another linked instance asks for, each good for a minute. */
export const createLinkedClaims = (now: () => number = Date.now) => {
  const open = new Map<string, number>();

  const prune = () => {
    for (const [claim, until] of open) if (until <= now()) open.delete(claim);
  };

  return {
    issue: () => {
      prune();

      const claim = randomBytes(32).toString('base64url');

      open.set(hashKey(claim), now() + CLAIM_MS);

      return claim;
    },
    take: (claim: string) => {
      prune();

      return open.delete(hashKey(claim));
    },
  };
};

type LinkedProfileInput = {
  store: OwnedStore;
  principal: OwnerPrincipal;
  rename: (name: string) => Promise<unknown>;
  photo: ReturnType<typeof createOwnerPhoto>;
};

// A password hash in the scrypt form Better Auth keeps, so a pasted value can't be anything else.
const PASSWORD_HASH = /^[0-9a-f]{32}:[0-9a-f]{128}$/;

/** The owner's name, photo and password as linked instances share them. */
export const linkedProfileFields = ({ store, principal, rename, photo }: LinkedProfileInput) => ({
  name: {
    read: async () => principal.name,
    write: async (value: unknown) => {
      if (typeof value !== 'string')
        throw new WorkflowControlError('invalid-request', 'A linked name has to be text.');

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
      else
        throw new WorkflowControlError('invalid-request', 'A linked photo has to be base64 text.');
    },
  },
  password: {
    read: async () => store.access.run(async () => readPasswordHash(store, principal.id)),
    write: async (value: unknown) => {
      if (typeof value !== 'string' || !PASSWORD_HASH.test(value))
        throw new WorkflowControlError('invalid-request', 'A linked password has to be a hash.');

      await store.access.run(async () => storePasswordHash(store, principal.id, value));
    },
  },
});
