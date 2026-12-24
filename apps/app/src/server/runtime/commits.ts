import { LiveDoc } from '@earendil-works/pi-durable';
import type {
  CommitChange,
  CommitPublication,
  ConversationId,
  Harness,
} from '@earendil-works/pi-durable';
import * as z from 'zod/mini';

import { durableId } from '~/server/runtime/durable-ids';
import { BoardDoc } from '~/server/workflow/documents';

export type CommitCounts = {
  count: number;
  /**
   * Commits that change more than a reply's streaming text and tool output, which only the
   * conversation itself shows, so the dashboard doesn't wake many times a second while one streams.
   */
  settled: number;
  conversations: Map<ConversationId, number>;
  ownConversations: Map<ConversationId, number>;
  settledConversations: Map<ConversationId, number>;
  entryConversations: Map<ConversationId, number>;
  /** The conversation each subagent works for, so its usage and progress count there too. */
  owners: Map<ConversationId, ConversationId>;
};

const changedConversation = (change: CommitChange) => {
  switch (change.type) {
    case 'conversation':
      return change.value.id;
    case 'document':
    case 'document.copy':
      return change.conversationId;
    default:
      return change.value.conversationId;
  }
};

// The parts of a conversation's live state that change while a reply streams; whether it's running
// at all (`run`) is what the board reads.
const STREAMING = new Set<unknown>(['generation', 'tools', 'nestedTools']);

const streaming = (change: CommitChange) =>
  change.type === 'document' &&
  change.record.kind === LiveDoc.definition.kind &&
  change.kind === 'change' &&
  change.ops.length > 0 &&
  change.ops.every((op) => op[0] !== 'r' && STREAMING.has(op[1][0]));

const raise = (counts: Map<ConversationId, number>, id: ConversationId) =>
  counts.set(id, (counts.get(id) ?? 0) + 1);

const countCommit = (commits: CommitCounts, { changes }: CommitPublication) => {
  commits.count++;

  const settled = !changes.every(streaming);

  for (const change of changes) {
    if (change.type === 'conversation' && change.value.owner) {
      commits.owners.set(change.value.id, change.value.owner.conversationId);
    }
  }

  for (const id of new Set(changes.map(changedConversation))) {
    if (id !== undefined) raise(commits.ownConversations, id);
  }

  const touched = new Set<ConversationId>();
  const entryTouched = new Set<ConversationId>();

  for (const change of changes) {
    const changesContext = change.type === 'entry' || change.type === 'conversation';

    for (let id = changedConversation(change); id !== undefined; id = commits.owners.get(id)) {
      const seen = touched.has(id);
      const seenEntry = entryTouched.has(id);

      touched.add(id);

      if (changesContext) entryTouched.add(id);

      if (seen && (!changesContext || seenEntry)) break;
    }
  }

  for (const id of touched) {
    raise(commits.conversations, id);

    if (settled) raise(commits.settledConversations, id);

    if (entryTouched.has(id)) raise(commits.entryConversations, id);
  }

  return settled ? touched : undefined;
};

const BoardSchema = z.object({ tickets: z.record(z.string(), z.number()) });

const boardConversations = (changes: readonly CommitChange[]) => {
  for (const change of changes) {
    if (
      change.type !== 'document' ||
      change.kind !== 'change' ||
      change.record.kind !== BoardDoc.definition.kind
    ) {
      continue;
    }

    const board = z.safeParse(BoardSchema, change.value);

    if (board.success) {
      return new Set(Object.values(board.data.tickets).map((id) => durableId<ConversationId>(id)));
    }
  }

  return undefined;
};

const ownedBy = (commits: CommitCounts, id: ConversationId, gone: ReadonlySet<ConversationId>) => {
  for (let at: ConversationId | undefined = id; at !== undefined; at = commits.owners.get(at)) {
    if (gone.has(at)) return true;
  }

  return false;
};

// oxlint-disable-next-line visor/comments
// Pi Durable never deletes a conversation, so a removed one is only gone from the board.
const forget = (commits: CommitCounts, gone: ReadonlySet<ConversationId>) => {
  const known = new Set([...commits.conversations.keys(), ...commits.owners.keys()]);
  const removed = [...known].filter((id) => ownedBy(commits, id, gone));

  for (const id of removed) {
    commits.conversations.delete(id);
    commits.ownConversations.delete(id);
    commits.settledConversations.delete(id);
    commits.entryConversations.delete(id);
    commits.owners.delete(id);
  }
};

type CommitWatcher = (touched?: ReadonlySet<ConversationId>) => void;

export const countCommits = (harness: Harness) => {
  const watchers = new Set<CommitWatcher>();

  const counts: CommitCounts = {
    count: 0,
    settled: 0,
    conversations: new Map(),
    ownConversations: new Map(),
    settledConversations: new Map(),
    entryConversations: new Map(),
    owners: new Map(),
  };

  const settled: CommitWatcher = (touched) => {
    counts.settled++;

    for (const watcher of watchers) watcher(touched);
  };

  let board: ReadonlySet<ConversationId> | undefined;

  const observation = harness.observeCommits({
    advance: (publication) => {
      const touched = countCommit(counts, publication);

      const listed = boardConversations(publication.changes);

      if (listed) {
        const gone = new Set([...(board ?? [])].filter((id) => !listed.has(id)));

        if (gone.size > 0) forget(counts, gone);

        board = listed;
      }

      if (touched) settled(touched);
    },
    end: () => {},
  });

  return {
    counts,
    settle: () => settled(),
    watch: (watcher: CommitWatcher) => {
      watchers.add(watcher);

      return () => {
        watchers.delete(watcher);
      };
    },
    stop: () => observation.detach(),
  };
};

export const conversationCommits = (commits: CommitCounts, id: ConversationId) =>
  commits.conversations.get(id) ?? 0;

export type ConversationReuse<T> = {
  get: (id: ConversationId) => T | undefined;
  set: (id: ConversationId, value: T) => void;
};

const UNCOUNTED = -1;

// oxlint-disable-next-line visor/comments -- only own commits are counted, so callers must not read others
/**
 * Values read per conversation, reused while it has had no commit of its own since, so they must
 * read no other conversation, not even a subagent's. Each read takes the counts before it starts,
 * so a commit landing during it reads again next time. Reads share what they keep, so two at once
 * both reuse it, and a value no read has asked about for two reads in a row, like a removed
 * conversation's, is dropped. A read under way as the cache is cleared keeps nothing.
 */
export const conversationCache = <T>(commits: CommitCounts) => {
  const held = new Map<ConversationId, { commits: number; value: T; read: number }>();
  let reads = 0;
  let clears = 0;

  const start = (): ConversationReuse<T> => {
    const read = ++reads;
    const started = commits.count;
    const cleared = clears;

    for (const [id, entry] of held) if (entry.read < read - 2) held.delete(id);

    // Only what was kept is counted up front, not every conversation ever seen. Another one takes
    // its count when it's set, if nothing has committed since the read started, or is read again.
    const before = new Map(
      [...held.keys()].map((id) => [id, commits.ownConversations.get(id) ?? 0]),
    );

    const countBefore = (id: ConversationId) =>
      before.get(id) ??
      (commits.count === started ? (commits.ownConversations.get(id) ?? 0) : UNCOUNTED);

    return {
      get: (id) => {
        const entry = held.get(id);

        if (!entry || entry.commits !== before.get(id)) return undefined;

        entry.read = Math.max(entry.read, read);

        return entry.value;
      },
      set: (id, value) => {
        if (cleared === clears) held.set(id, { commits: countBefore(id), value, read });
      },
    };
  };

  return Object.assign(start, {
    clear: () => {
      clears++;
      held.clear();
    },
  });
};
