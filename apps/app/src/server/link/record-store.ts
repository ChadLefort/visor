/** What a linked group can keep one copy of, besides its settings. */
export const RECORD_KINDS = ['todos', 'events'] as const;

export type RecordKind = (typeof RECORD_KINDS)[number];

/**
 * A synced to-do or event as the group sees it: its value without the revision each instance keeps
 * for itself, and `at`, its last edit. A deleted one is a tombstone, so a stale copy can't bring it
 * back.
 */
export type SyncRecord = { id: string; at: number; value?: unknown; deleted?: true };

/** Where one kind of record lives here. `self` is this instance's address, for what it names. */
export type RecordStore = {
  /** Every record here, tombstones included. */
  read: (self: string) => Promise<SyncRecord[]>;
  /**
   * Keeps each record that's newer than this instance's copy, checked again as it's written, and
   * gives the ids of those it refused: newer, but not a to-do or event it can read.
   */
  write: (records: SyncRecord[], self: string) => Promise<string[]>;
};
