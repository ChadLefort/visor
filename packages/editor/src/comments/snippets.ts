import { type CodeComment, commentEndLine } from '@visor/shared/code/comments';
import { isRecordOf, persistedStore } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

/** A comment that's been sent, which stays in the file until it's dismissed. */
export type SentComment = CodeComment & {
  sentTo: string;
  /** The conversation, whose list says whether it's resolved. */
  sentKey?: string;
  sentAt?: string;
};

type FolderSnippets = { pending: CodeComment[]; sent: SentComment[] };

type Snippets = { folders: Record<string, FolderSnippets> };

const MAX_SNIPPETS = 10;
const MAX_SENT = 50;
// Well under what a message can hold, so one long yank can't use it all up.
const MAX_SNIPPET_LENGTH = 6000;
const NONE: CodeComment[] = [];
const NONE_SENT: SentComment[] = [];

const isSnippet = (value: unknown) => {
  const { id, path, line, text } = (value ?? {}) as Record<string, unknown>;

  return (
    typeof id === 'string' &&
    typeof path === 'string' &&
    typeof line === 'number' &&
    typeof text === 'string'
  );
};

const isFolder = (value: unknown): value is FolderSnippets => {
  const { pending, sent } = (value ?? {}) as Record<string, unknown>;

  return (
    Array.isArray(pending) &&
    pending.every(isSnippet) &&
    Array.isArray(sent) &&
    sent.every(isSnippet)
  );
};

// Code and the conversation are different views, so what's picked out of a file waits here for
// the next message in its folder, through a reload too.
const snippets = persistedStore<Snippets>({
  key: 'visor:comments:snippets',
  defaults: { folders: {} },
  accept: (value): value is Snippets =>
    isRecordOf((value as Partial<Snippets> | null)?.folders, isFolder),
});

// Moving comments happens mid-update, where an editor can't be told yet.
let moving = false;

const change = (folder: string, next: Partial<FolderSnippets>) =>
  snippets.setState(({ folders }) => {
    const pending = next.pending ?? folders[folder]?.pending ?? NONE;
    const sent = next.sent ?? folders[folder]?.sent ?? NONE_SENT;
    const rest = Object.fromEntries(Object.entries(folders).filter(([other]) => other !== folder));

    return {
      folders: pending.length || sent.length ? { ...rest, [folder]: { pending, sent } } : rest,
    };
  });

export const subscribeSnippets = (listener: () => void) =>
  snippets.subscribe(() => {
    if (moving) queueMicrotask(listener);
    else listener();
  });

const pendingIn = ({ folders }: Snippets, folder: string | undefined) =>
  (folder && folders[folder]?.pending) || NONE;

const sentIn = ({ folders }: Snippets, folder: string | undefined) =>
  (folder && folders[folder]?.sent) || NONE_SENT;

export const pendingSnippets = (folder: string | undefined) =>
  pendingIn(snippets.getState(), folder);

export const sentComments = (folder: string | undefined) => sentIn(snippets.getState(), folder);

export const usePendingSnippets = (folder: string | undefined) =>
  useStore(snippets, (state) => pendingIn(state, folder));

export const useSentComments = (folder: string | undefined) =>
  useStore(snippets, (state) => sentIn(state, folder));

// A comment was written on purpose and a yank may not have been, so yanks make room first.
const withRoom = (items: CodeComment[]) => {
  if (items.length < MAX_SNIPPETS) return items;

  const oldest = items.findIndex((item) => !item.note);

  return oldest < 0 ? items : items.filter((_item, index) => index !== oldest);
};

/** Adds a snippet, or moves a plain one already waiting to the end. */
export const addSnippet = (folder: string, snippet: Omit<CodeComment, 'id'> & { id?: string }) => {
  const whole = snippet.text.replace(/\n+$/, '');

  const text =
    whole.length > MAX_SNIPPET_LENGTH
      ? `${whole.slice(0, MAX_SNIPPET_LENGTH)}\n… cut off here, ${snippet.path} has the rest`
      : whole;

  // A blank line with nothing said about it isn't worth sending.
  if (!text.trim() && !snippet.note && !snippet.whole) return;

  // Editing keeps its id. A plain yank of the same lines is the same thing again, but a comment
  // says something of its own, so nothing replaces one but editing it.
  const others = pendingSnippets(folder).filter(
    (item) =>
      item.id !== snippet.id &&
      (item.note || item.path !== snippet.path || item.line !== snippet.line || item.text !== text),
  );

  // Editing a reply keeps it a reply.
  const replyTo = pendingSnippets(folder).find(({ id }) => id === snippet.id)?.replyTo;

  change(folder, {
    pending: [
      ...withRoom(others),
      { ...(replyTo ? { replyTo } : {}), ...snippet, text, id: snippet.id ?? crypto.randomUUID() },
    ],
  });
};

export const removeSnippets = (folder: string | undefined, gone: CodeComment[]) => {
  if (!folder) return;

  const ids = new Set(gone.map(({ id }) => id));

  change(folder, { pending: pendingSnippets(folder).filter(({ id }) => !ids.has(id)) });
};

/** A message carried these: they stop waiting, and those with a note stay in their file as sent. */
export const markSent = (
  folder: string | undefined,
  carried: CodeComment[],
  to: { key: string; summary: string },
) => {
  if (!folder || !carried.length) return;

  // One edited while this was sending isn't what went, so it keeps waiting.
  const went = (item: CodeComment) =>
    carried.some(
      ({ id, note, text }) => id === item.id && note === item.note && text === item.text,
    );

  const sentAt = new Date().toISOString();

  change(folder, {
    pending: pendingSnippets(folder).filter((item) => !went(item)),
    sent: [
      ...sentComments(folder),
      ...carried
        .filter(({ note }) => note)
        .map((item) => ({
          ...item,
          text: item.text.replace(/\n+$/, ''),
          sentTo: to.summary,
          sentKey: to.key,
          sentAt,
        })),
    ].slice(-MAX_SENT),
  });
};

/** Sent comments kept somewhere else, like the iPhone app, back beside any this page still has. */
export const keepSent = (folder: string, kept: SentComment[]) => {
  const known = new Set(sentComments(folder).map(({ id }) => id));

  change(folder, {
    sent: [...kept.filter(({ id }) => !known.has(id)), ...sentComments(folder)].slice(-MAX_SENT),
  });
};

/** Dismisses a sent comment and the owner's replies in its thread. */
export const dismissSent = (folder: string, id: string) =>
  change(folder, {
    sent: sentComments(folder).filter((item) => item.id !== id && item.replyTo?.id !== id),
  });

/**
 * The lines comments are on now, after edits above them. At once, since one command can make several
 * edits in a row, each starting from here. Only the telling waits, since it runs mid-update.
 */
export const moveComments = (folder: string, lines: ReadonlyMap<string, number>) => {
  const moved = <T extends CodeComment>(item: T) => {
    const line = lines.get(item.id);

    return line === undefined
      ? item
      : {
          ...item,
          line,
          ...(item.endLine === undefined ? {} : { endLine: item.endLine + line - item.line }),
        };
  };

  moving = true;

  try {
    change(folder, {
      pending: pendingSnippets(folder).map(moved),
      sent: sentComments(folder).map(moved),
    });
  } finally {
    moving = false;
  }
};

export const moveSnippetFiles = (folder: string, moved: (path: string) => string) => {
  const along = <T extends CodeComment>(item: T) => ({ ...item, path: moved(item.path) });

  change(folder, {
    pending: pendingSnippets(folder).map(along),
    sent: sentComments(folder).map(along),
  });
};

/** Where a snippet came from, as `src/app.ts:4` or `src/app.ts:4-6`. */
export const snippetLocation = (
  comment: Pick<CodeComment, 'path' | 'line' | 'endLine' | 'text' | 'whole'>,
) => {
  const { path, line, whole } = comment;

  if (whole) return path;

  const last = commentEndLine(comment);

  return last === line ? `${path}:${line}` : `${path}:${line}-${last}`;
};

// A fence longer than any run of backticks in the code, so the code can't close it.
const fenceFor = (text: string) => {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(([run]) => run.length));

  return '`'.repeat(Math.max(3, longest + 1));
};

export const snippetMessage = (snippet: CodeComment) => {
  if (snippet.whole) return `\`${snippet.path}\``;

  const fence = fenceFor(snippet.text);
  const language = /\.(\w+)$/.exec(snippet.path)?.[1] ?? '';

  return `\`${snippetLocation(snippet)}\`\n${fence}${language}\n${snippet.text}\n${fence}`;
};
