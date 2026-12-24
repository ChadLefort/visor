import { Database } from 'bun:sqlite';

import { drizzle } from 'drizzle-orm/bun-sqlite';

import * as schema from '~/server/database/schema';

import { verifyLocalDevice } from '../local-device';
import type { DeviceOptions } from '../local-device';
import { readOwnerRow } from '../owner-store';

/**
 * Whether a profile's device key works on this machine. A copied profile brings the other machine's
 * key along, so the key being there says nothing. Reads only, so a running backend can keep the
 * profile, and an unreadable profile isn't trusted.
 */
export const trustsThisDevice = async (path: string, device: DeviceOptions) => {
  let connection: Database | undefined;

  try {
    connection = new Database(path, { readonly: true, strict: true });

    const store = { path, db: drizzle(connection, { schema }) };
    const owner = readOwnerRow(store);

    return owner !== undefined && (await verifyLocalDevice(store, owner.id, device)) !== null;
  } catch {
    return false;
  } finally {
    connection?.close();
  }
};
