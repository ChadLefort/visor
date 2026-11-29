export const RECORD_KINDS = ['todos', 'events'] as const;

export type RecordKind = (typeof RECORD_KINDS)[number];

/**
 * A synced todo or event as the group sees it: its value without the revision each instance keeps
 * for itself, and `at`, its last edit. A deleted one is a tombstone, so a stale copy can't bring it
 * back.
 */
export type SyncRecord = { id: string; at: number; value?: unknown; deleted?: true };

export type RecordStore = {
  read: (self: string) => Promise<SyncRecord[]>;
  write: (records: SyncRecord[], self: string) => Promise<string[]>;
};
