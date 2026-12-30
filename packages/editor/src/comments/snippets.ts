import { CodeCommentSchema, MAX_SNIPPETS } from '@visor/shared/code/comments';
import type { CodeComment } from '@visor/shared/code/comments';
import {
  SentCommentSchema,
  withoutSent,
  withSent,
} from '@visor/shared/comment-threads/sent-comments';
import type { SentComment, SentTo } from '@visor/shared/comment-threads/sent-comments';
import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';
import { createStore, useStore } from 'zustand';

const DirectorySnippetsSchema = z.object({
  pending: z.array(CodeCommentSchema),
  sent: z.array(SentCommentSchema),
});

type DirectorySnippets = z.infer<typeof DirectorySnippetsSchema>;

const SnippetsSchema = z.object({ folders: z.record(z.string(), DirectorySnippetsSchema) });

type Snippets = z.infer<typeof SnippetsSchema>;

const MAX_SNIPPET_LENGTH = 6000;
const NONE: CodeComment[] = [];
const NONE_SENT: SentComment[] = [];

const snippets = persistedStore<Snippets>({
  key: 'visor:comments:snippets',
  defaults: { folders: {} },
  schema: SnippetsSchema,
});

// Moving comments happens mid-update, where an editor can't be told yet.
let moving = false;

const change = (directory: string, next: Partial<DirectorySnippets>) =>
  snippets.setState(({ folders: directories }) => {
    const pending = next.pending ?? directories[directory]?.pending ?? NONE;
    const sent = next.sent ?? directories[directory]?.sent ?? NONE_SENT;

    const rest = Object.fromEntries(
      Object.entries(directories).filter(([other]) => other !== directory),
    );

    return {
      folders: pending.length || sent.length ? { ...rest, [directory]: { pending, sent } } : rest,
    };
  });

export const subscribeSnippets = (listener: () => void) =>
  snippets.subscribe(() => {
    if (moving) queueMicrotask(listener);
    else listener();
  });

const pendingIn = ({ folders: directories }: Snippets, directory: string | undefined) =>
  (directory && directories[directory]?.pending) || NONE;

const sentIn = ({ folders: directories }: Snippets, directory: string | undefined) =>
  (directory && directories[directory]?.sent) || NONE_SENT;

export const pendingSnippets = (directory: string | undefined) =>
  pendingIn(snippets.getState(), directory);

export const sentComments = (directory: string | undefined) =>
  sentIn(snippets.getState(), directory);

export const usePendingSnippets = (directory: string | undefined) =>
  useStore(snippets, (state) => pendingIn(state, directory));

export const useSentComments = (directory: string | undefined) =>
  useStore(snippets, (state) => sentIn(state, directory));

const withRoom = (items: CodeComment[]) => {
  if (items.length < MAX_SNIPPETS) return items;

  const oldest = items.findIndex((item) => !item.note);

  return oldest < 0 ? items : items.filter((_item, index) => index !== oldest);
};

export type NewSnippet = Omit<CodeComment, 'id'> & { id?: string };

export const snippetFrom = (snippet: NewSnippet): CodeComment | undefined => {
  const whole = snippet.text.replace(/(?<!\n)\n+$/, '');

  const text =
    whole.length > MAX_SNIPPET_LENGTH
      ? `${whole.slice(0, MAX_SNIPPET_LENGTH)}\n… cut off here, ${snippet.path} has the rest`
      : whole;

  if (!text.trim() && !snippet.note && !snippet.whole) return undefined;

  return { ...snippet, text, id: snippet.id ?? crypto.randomUUID() };
};

export const addSnippet = (directory: string, added: NewSnippet) => {
  const snippet = snippetFrom(added);

  if (!snippet) return;

  const others = pendingSnippets(directory).filter(
    (item) =>
      item.id !== snippet.id &&
      (item.note ||
        item.path !== snippet.path ||
        item.line !== snippet.line ||
        item.text !== snippet.text),
  );

  const replyTo = pendingSnippets(directory).find(({ id }) => id === snippet.id)?.replyTo;

  change(directory, {
    pending: [...withRoom(others), { ...(replyTo ? { replyTo } : {}), ...snippet }],
  });
};

export const removeSnippets = (directory: string | undefined, gone: CodeComment[]) => {
  if (!directory) return;

  const ids = new Set(gone.map(({ id }) => id));

  change(directory, { pending: pendingSnippets(directory).filter(({ id }) => !ids.has(id)) });
};

export const markSent = (directory: string | undefined, carried: CodeComment[], to: SentTo) => {
  if (!directory || !carried.length) return;

  const went = (item: CodeComment) =>
    carried.some(
      ({ id, note, text }) => id === item.id && note === item.note && text === item.text,
    );

  change(directory, {
    pending: pendingSnippets(directory).filter((item) => !went(item)),
    sent: withSent(sentComments(directory), carried, to),
  });
};

// oxlint-disable-next-line visor/comments -- a tab switched away from loses its editor and builds another
/** The comments on their way, kept apart from the box, which another tab or pane can draw again meanwhile. */
const leaving = createStore<{ ids: readonly string[] }>(() => ({ ids: [] }));

export const useIsSending = (id: string | undefined) =>
  useStore(leaving, ({ ids }) => id !== undefined && ids.includes(id));

export const whileSending = async <T>(id: string, sent: Promise<T>) => {
  leaving.setState(({ ids }) => ({ ids: [...ids, id] }));

  try {
    return await sent;
  } finally {
    leaving.setState(({ ids }) => ({ ids: ids.filter((other) => other !== id) }));
  }
};

export const dismissSent = (directory: string, id: string) =>
  change(directory, { sent: withoutSent(sentComments(directory), id) });

export const moveComments = (directory: string, lines: ReadonlyMap<string, number>) => {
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
    change(directory, {
      pending: pendingSnippets(directory).map(moved),
      sent: sentComments(directory).map(moved),
    });
  } finally {
    moving = false;
  }
};

export const moveSnippetFiles = (directory: string, moved: (path: string) => string) => {
  const along = <T extends CodeComment>(item: T) => ({ ...item, path: moved(item.path) });

  change(directory, {
    pending: pendingSnippets(directory).map(along),
    sent: sentComments(directory).map(along),
  });
};
