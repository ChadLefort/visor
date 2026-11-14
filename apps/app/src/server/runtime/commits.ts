import {
  type CommitChange,
  type CommitPublication,
  type ConversationId,
  type Harness,
  LiveDoc,
} from '@earendil-works/pi-durable';

/**
 * How many commits the Harness has published, in all and per conversation, so a reader can tell
 * when nothing changed.
 */
export type CommitCounts = {
  count: number;
  /**
   * Commits that change more than a reply's streaming text and tool output, which only the
   * conversation itself shows, so the dashboard doesn't wake many times a second while one streams.
   */
  settled: number;
  conversations: Map<ConversationId, number>;
  /** Each conversation's `settled` commits, which can change what its model sees. */
  settledConversations: Map<ConversationId, number>;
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

const countCommit = (commits: CommitCounts, { changes }: CommitPublication) => {
  commits.count++;

  const settled = !changes.every(streaming);

  if (settled) commits.settled++;

  for (const change of changes)
    if (change.type === 'conversation' && change.value.owner)
      commits.owners.set(change.value.id, change.value.owner.conversationId);

  const touched = new Set<ConversationId>();

  for (const change of changes)
    for (
      let id = changedConversation(change);
      id !== undefined && !touched.has(id);
      id = commits.owners.get(id)
    )
      touched.add(id);

  for (const id of touched) {
    commits.conversations.set(id, (commits.conversations.get(id) ?? 0) + 1);

    if (settled)
      commits.settledConversations.set(id, (commits.settledConversations.get(id) ?? 0) + 1);
  }
};

/** Counts every commit the Harness publishes from now on, until `stop`. */
export const countCommits = (harness: Harness) => {
  const counts: CommitCounts = {
    count: 0,
    settled: 0,
    conversations: new Map(),
    settledConversations: new Map(),
    owners: new Map(),
  };

  const observation = harness.observeCommits({
    advance: (publication) => countCommit(counts, publication),
    end: () => {},
  });

  return { counts, stop: () => observation.detach() };
};

/** A conversation's commit count, including its subagents'. */
export const conversationCommits = (commits: CommitCounts, id: ConversationId) =>
  commits.conversations.get(id) ?? 0;

/** What one read of several conversations may reuse from the last, and keeps for the next. */
export type ConversationReuse<T> = {
  get: (id: ConversationId) => T | undefined;
  set: (id: ConversationId, value: T) => void;
};

/** A count no conversation has, for a value that has to be read again. */
const UNCOUNTED = -1;

/**
 * Values read per conversation, reused while it has had no commit since and they're younger than
 * `maxAgeMs`. The age limit covers a subagent from before the counts started, whose commits don't
 * yet count for its owner. Each read takes the counts before it starts, so a commit landing during
 * it reads again next time. Reads share what they keep, so two at once both reuse it, and a value
 * no read has asked about for two reads in a row, like a removed conversation's, is dropped.
 */
export const conversationCache = <T>(commits: CommitCounts, maxAgeMs: number) => {
  const held = new Map<ConversationId, { commits: number; at: number; value: T; read: number }>();
  let reads = 0;

  return (): ConversationReuse<T> => {
    const read = ++reads;
    const started = commits.count;
    const at = Date.now();

    for (const [id, entry] of held) if (entry.read < read - 2) held.delete(id);

    // Only what was kept is counted up front, not every conversation ever seen. Another one takes
    // its count when it's set, if nothing has committed since the read started, or is read again.
    const before = new Map([...held.keys()].map((id) => [id, commits.conversations.get(id) ?? 0]));

    const countBefore = (id: ConversationId) =>
      before.get(id) ??
      (commits.count === started ? (commits.conversations.get(id) ?? 0) : UNCOUNTED);

    return {
      get: (id) => {
        const entry = held.get(id);

        if (!entry || entry.commits !== before.get(id) || at - entry.at >= maxAgeMs)
          return undefined;

        entry.read = Math.max(entry.read, read);

        return entry.value;
      },
      set: (id, value) => held.set(id, { commits: countBefore(id), at, value, read }),
    };
  };
};
