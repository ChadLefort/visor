import { CodeCommentSchema } from '@visor/shared/code/comments';
import type { CodeComment } from '@visor/shared/code/comments';
import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

const SentCommentSchema = z.extend(CodeCommentSchema, {
  sentTo: z.string(),
  sentKey: z.optional(z.string()),
  sentAt: z.optional(z.string()),
});

export type SentComment = z.infer<typeof SentCommentSchema>;

const DirectorySnippetsSchema = z.object({
  pending: z.array(CodeCommentSchema),
  sent: z.array(SentCommentSchema),
});

type DirectorySnippets = z.infer<typeof DirectorySnippetsSchema>;

const SnippetsSchema = z.object({ folders: z.record(z.string(), DirectorySnippetsSchema) });

type Snippets = z.infer<typeof SnippetsSchema>;

const MAX_SNIPPETS = 10;
const MAX_SENT = 50;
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

// A comment was written on purpose and a yank may not have been, so yanks make room first.
const withRoom = (items: CodeComment[]) => {
  if (items.length < MAX_SNIPPETS) return items;

  const oldest = items.findIndex((item) => !item.note);

  return oldest < 0 ? items : items.filter((_item, index) => index !== oldest);
};

export const addSnippet = (
  directory: string,
  snippet: Omit<CodeComment, 'id'> & { id?: string },
) => {
  const whole = snippet.text.replace(/\n+$/, '');

  const text =
    whole.length > MAX_SNIPPET_LENGTH
      ? `${whole.slice(0, MAX_SNIPPET_LENGTH)}\n… cut off here, ${snippet.path} has the rest`
      : whole;

  if (!text.trim() && !snippet.note && !snippet.whole) return;

  // Editing keeps its id. A plain yank of the same lines is the same thing again, but a comment
  // says something of its own, so nothing replaces one but editing it.
  const others = pendingSnippets(directory).filter(
    (item) =>
      item.id !== snippet.id &&
      (item.note || item.path !== snippet.path || item.line !== snippet.line || item.text !== text),
  );

  const replyTo = pendingSnippets(directory).find(({ id }) => id === snippet.id)?.replyTo;

  change(directory, {
    pending: [
      ...withRoom(others),
      { ...(replyTo ? { replyTo } : {}), ...snippet, text, id: snippet.id ?? crypto.randomUUID() },
    ],
  });
};

export const removeSnippets = (directory: string | undefined, gone: CodeComment[]) => {
  if (!directory) return;

  const ids = new Set(gone.map(({ id }) => id));

  change(directory, { pending: pendingSnippets(directory).filter(({ id }) => !ids.has(id)) });
};

export const markSent = (
  directory: string | undefined,
  carried: CodeComment[],
  to: { key: string; summary: string },
) => {
  if (!directory || !carried.length) return;

  // One edited while this was sending isn't what went, so it keeps waiting.
  const went = (item: CodeComment) =>
    carried.some(
      ({ id, note, text }) => id === item.id && note === item.note && text === item.text,
    );

  const sentAt = new Date().toISOString();

  change(directory, {
    pending: pendingSnippets(directory).filter((item) => !went(item)),
    sent: [
      ...sentComments(directory),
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

export const dismissSent = (directory: string, id: string) =>
  change(directory, {
    sent: sentComments(directory).filter((item) => item.id !== id && item.replyTo?.id !== id),
  });

/**
 * The lines comments are on now, after edits above them. At once, since one command can make several
 * edits in a row, each starting from here. Only the telling waits, since it runs mid-update.
 */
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
