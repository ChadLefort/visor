import * as z from 'zod/mini';

import { JsonObjectSchema } from '../wire';
import { SSE_EVENTS } from './transport';

/**
 * What the client holds, as JSON: each item of the split-off list and every other key, and for a
 * list whose items never change once listed, each item's JSON by its `id`.
 */
export type HeldValue = {
  items: string[];
  keys: Map<string, string>;
  ids?: Map<string, string>;
  revision: number;
};

export const StreamSnapshotSchema = z.object({
  revision: z.int().check(z.gte(0)),
  value: JsonObjectSchema,
});

/** Patches must follow the last snapshot or patch in sequence.
 * Text offsets count JavaScript UTF-16 code units, including surrogate pairs.
 */
export const SnapshotPatchSchema = z.object({
  revision: z.int().check(z.gt(0)),
  /** Text appends as [key, UTF-16 offset, tail], without repeating field names per chunk. */
  text: z.optional(z.array(z.tuple([z.string(), z.int().check(z.gte(0)), z.string()]))),
  // oxlint-disable-next-line visor/comments
  /** Items dropped from the front of the split list as a window of the latest slides; `append.from` counts after them. */
  drop: z.optional(z.int().check(z.gt(0))),
  append: z.optional(z.object({ from: z.int().check(z.gte(0)), items: z.array(z.unknown()) })),
  set: z._default(JsonObjectSchema, {}),
  unset: z._default(z.array(z.string()), []),
});

// Every item while a reply streams, so a plain look rather than a schema.
const itemId = (item: unknown) => {
  const id = typeof item === 'object' && item !== null ? (item as { id?: unknown }).id : undefined;

  return typeof id === 'string' ? id : undefined;
};

export type Stable = boolean | ((item: unknown) => boolean);

const stableItems = (
  items: unknown[],
  known: Map<string, string>,
  stable: Exclude<Stable, false>,
) => {
  const ids = new Map<string, string>();

  const held = items.map((item) => {
    const id = stable === true || stable(item) ? itemId(item) : undefined;
    const data = (id === undefined ? undefined : known.get(id)) ?? JSON.stringify(item) ?? 'null';

    if (id !== undefined) ids.set(id, data);

    return data;
  });

  return { items: held, ids };
};

const heldValue = (
  value: Record<string, unknown>,
  split: string,
  items: unknown[],
  stable: Stable,
  known?: Map<string, string>,
): HeldValue => {
  const keys = new Map<string, string>();
  const revision = 0;

  for (const [key, entry] of Object.entries(value)) {
    if (key === split) continue;

    const data = JSON.stringify(entry);

    if (data !== undefined) keys.set(key, data);
  }

  if (stable !== false) {
    return { ...stableItems(items, known ?? new Map<string, string>(), stable), keys, revision };
  }

  return { items: items.map((item) => JSON.stringify(item) ?? 'null'), keys, revision };
};

const slideFrom = (previous: string[], next: string[]) => {
  const drop = Math.max(
    next.length && previous[0] !== next[0] ? previous.indexOf(next[0] ?? '') : 0,
    0,
  );

  if (next.length < previous.length - drop) return undefined;

  let from = 0;

  while (drop + from < previous.length && previous[drop + from] === next[from]) from++;

  return drop + from >= previous.length - 1 ? { drop, from } : undefined;
};

const jsonObject = (entries: [string, string][]) =>
  `{${entries.map(([key, data]) => `${JSON.stringify(key)}:${data}`).join(',')}}`;

const textLength = (json: string) => {
  let length = json.length - 2;

  for (let at = json.indexOf('\\'); at !== -1; at = json.indexOf('\\', at)) {
    const escape = json[at + 1] === 'u' ? 6 : 2;

    length -= escape - 1;
    at += escape;
  }

  return length;
};

// JSON escapes each code unit on its own, and no escape starts another, so the new text's JSON
// starts with the old one's less its closing quote exactly when the text only grew. The one
// exception, a lone high surrogate that gains its pair, writes differently and goes out whole. So
// a growing reply is matched and cut from its JSON without parsing either side.
const textTail = (before: string | undefined, data: string) => {
  if (!before?.startsWith('"') || !data.startsWith('"')) return undefined;

  const open = before.slice(0, -1);

  return data.startsWith(open) ? `"${data.slice(open.length)}` : undefined;
};

const patchData = (
  previous: HeldValue,
  next: HeldValue,
  { drop, from }: { drop: number; from: number },
) => {
  const parts: [string, string][] = [];
  const changed = [...next.keys].filter(([key, data]) => previous.keys.get(key) !== data);
  const text: string[] = [];

  const set = changed.filter(([key, data]) => {
    const before = previous.keys.get(key);
    const tail = textTail(before, data);

    if (before === undefined || tail === undefined) return true;

    text.push(`[${JSON.stringify(key)},${textLength(before)},${tail}]`);

    return false;
  });

  const unset = [...previous.keys.keys()].filter((key) => !next.keys.has(key));

  if (drop) parts.push(['drop', String(drop)]);

  if (from < next.items.length) {
    parts.push(['append', `{"from":${from},"items":[${next.items.slice(from).join(',')}]}`]);
  }

  if (text.length) parts.push(['text', `[${text.join(',')}]`]);

  if (set.length) parts.push(['set', jsonObject(set)]);

  if (unset.length) parts.push(['unset', JSON.stringify(unset)]);

  if (!parts.length) return undefined;

  next.revision = previous.revision + 1;
  parts.unshift(['revision', String(next.revision)]);

  return jsonObject(parts);
};

const wholeData = (value: Record<string, unknown>, split: string, held: HeldValue) => {
  const data = jsonObject(
    Object.keys(value).flatMap((key): [string, string][] => {
      if (key === split) return [[key, `[${held.items.join(',')}]`]];

      const data = held.keys.get(key);

      return data === undefined ? [] : [[key, data]];
    }),
  );

  return `{"revision":${held.revision},"value":${data}}`;
};

export const splitChanges = (
  previous: HeldValue | undefined,
  value: Record<string, unknown>,
  split: string,
  items: unknown[],
  stable: Stable = false,
) => {
  const next = heldValue(value, split, items, stable, previous?.ids);
  const slide = previous && slideFrom(previous.items, next.items);

  if (!previous || slide === undefined) {
    next.revision = previous ? previous.revision + 1 : 0;

    return { held: next, data: wholeData(value, split, next) };
  }

  next.revision = previous.revision;

  const data = patchData(previous, next, slide);

  return { held: next, event: SSE_EVENTS.patch, data };
};

const isUnknownArray = (value: unknown): value is unknown[] => Array.isArray(value);

const appended = (
  list: unknown,
  { drop = 0, append }: Pick<z.infer<typeof SnapshotPatchSchema>, 'drop' | 'append'>,
) => {
  if (!isUnknownArray(list) || drop > list.length) return undefined;

  const kept = drop ? list.slice(drop) : list;

  if (append === undefined) return kept;

  if (append.from > kept.length) return undefined;

  return [...kept.slice(0, append.from), ...append.items];
};

export const applyPatch = (base: Record<string, unknown>, patch: unknown, split: string) => {
  const parsed = SnapshotPatchSchema.safeParse(patch);

  if (!parsed.success) return undefined;

  const { drop, append, text, set, unset } = parsed.data;
  const list = appended(base[split], { drop, append });

  if (!list) return undefined;

  const tails = new Map<string, string>();
  const removed = new Set(unset);

  for (const [key, from, tail] of text ?? []) {
    const current = base[key];

    if (
      typeof current !== 'string' ||
      current.length !== from ||
      key === split ||
      tails.has(key) ||
      Object.hasOwn(set, key) ||
      removed.has(key)
    ) {
      return undefined;
    }

    tails.set(key, current + tail);
  }

  // Spread rather than assigned, so a key like __proto__ stays an own property, as JSON has it.
  const value = { ...base, ...set, ...Object.fromEntries(tails), [split]: list };

  for (const key of removed) delete value[key];

  return value;
};
