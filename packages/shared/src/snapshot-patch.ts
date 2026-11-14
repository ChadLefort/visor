import * as z from 'zod/mini';

import { SSE_EVENTS } from './transport';
import { JsonObjectSchema } from './wire';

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

/** Every sent snapshot and patch advances the connection's revision, starting at zero. */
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
  append: z.optional(z.object({ from: z.int().check(z.gte(0)), items: z.array(z.unknown()) })),
  set: z._default(JsonObjectSchema, {}),
  unset: z._default(z.array(z.string()), []),
});

// Every item while a reply streams, so a plain look rather than a schema.
const itemId = (item: unknown) => {
  const id = typeof item === 'object' && item !== null ? (item as { id?: unknown }).id : undefined;

  return typeof id === 'string' ? id : undefined;
};

/** Whether an item never changes once listed with an `id`, for all items or each one. */
export type Stable = boolean | ((item: unknown) => boolean);

// Items already serialized are taken from `known` by id rather than serialized again.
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

// Leaves out the keys JSON leaves out, like those set to undefined, as the whole value would.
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

  if (stable !== false)
    return { ...stableItems(items, known ?? new Map(), stable), keys, revision };

  return { items: items.map((item) => JSON.stringify(item) ?? 'null'), keys, revision };
};

// Where the list stops matching the one sent, when it only grew or changed its last item, like a
// transcript taking its next entry. A shifted window, an edit or a removal goes out whole.
const appendFrom = (previous: string[], next: string[]) => {
  if (next.length < previous.length) return undefined;

  let from = 0;

  while (from < previous.length && previous[from] === next[from]) from++;

  return from >= previous.length - 1 ? from : undefined;
};

const jsonObject = (entries: [string, string][]) =>
  `{${entries.map(([key, data]) => `${JSON.stringify(key)}:${data}`).join(',')}}`;

// A text's length from its JSON, where each escape, like \n or \u00e9, is one code unit.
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

// Built from the JSON already made, so nothing is serialized twice.
const patchData = (previous: HeldValue, next: HeldValue, from: number) => {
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

  if (from < next.items.length)
    parts.push(['append', `{"from":${from},"items":[${next.items.slice(from).join(',')}]}`]);

  if (text.length) parts.push(['text', `[${text.join(',')}]`]);

  if (set.length) parts.push(['set', jsonObject(set)]);

  if (unset.length) parts.push(['unset', JSON.stringify(unset)]);

  if (!parts.length) return undefined;

  next.revision = previous.revision + 1;
  parts.unshift(['revision', String(next.revision)]);

  return jsonObject(parts);
};

// The whole value as JSON.stringify gives it, in its key order, from the JSON already made.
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

/**
 * What to send for a value whose `split` key holds a list, given what the client holds: the whole
 * value, a patch or nothing. The client holds `held` once it's sent. With `stable`, an item with an
 * `id`, like a settled transcript message, never changes, so it's serialized only once.
 */
export const splitChanges = (
  previous: HeldValue | undefined,
  value: Record<string, unknown>,
  split: string,
  items: unknown[],
  stable: Stable = false,
) => {
  const next = heldValue(value, split, items, stable, previous?.ids);
  const from = previous && appendFrom(previous.items, next.items);

  if (!previous || from === undefined) {
    next.revision = previous ? previous.revision + 1 : 0;

    return { held: next, data: wholeData(value, split, next) };
  }

  next.revision = previous.revision;

  const data = patchData(previous, next, from);

  return { held: next, event: SSE_EVENTS.patch, data };
};

const appended = (list: unknown, append: z.infer<typeof SnapshotPatchSchema>['append']) => {
  if (!Array.isArray(list)) return undefined;

  if (append === undefined) return list;

  if (append.from > list.length) return undefined;

  return [...list.slice(0, append.from), ...append.items];
};

/** A patch laid over the value rebuilt so far, or nothing when it doesn't fit it. */
export const applyPatch = (base: Record<string, unknown>, patch: unknown, split: string) => {
  const parsed = SnapshotPatchSchema.safeParse(patch);

  if (!parsed.success) return undefined;

  const { append, text, set, unset } = parsed.data;
  const list = appended(base[split], append);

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
    )
      return undefined;

    tails.set(key, current + tail);
  }

  // Spread rather than assigned, so a key like __proto__ stays an own property, as JSON has it.
  const value = { ...base, ...set, ...Object.fromEntries(tails), [split]: list };

  for (const key of removed) delete value[key];

  return value;
};
