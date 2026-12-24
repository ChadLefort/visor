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

const PATCH_GROWTH_HEADER = 'X-Visor-Patches';
const PATCH_GROWTH_VALUE = 'grow';

// oxlint-disable-next-line visor/comments -- installed apps drop a patch key they don't know without failing
/** Only a client that sends these gets `grow`. */
export const PATCH_GROWTH_HEADERS = { [PATCH_GROWTH_HEADER]: PATCH_GROWTH_VALUE } as const;

export const wantsPatchGrowth = (headers: Headers) =>
  headers.get(PATCH_GROWTH_HEADER)?.trim() === PATCH_GROWTH_VALUE;

const PathSchema = z.array(z.union([z.string(), z.int().check(z.gte(0))])).check(z.minLength(2));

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
  // oxlint-disable-next-line visor/comments -- the wire contract with the apps
  /**
   * Text inside another key's value, like a running tool's output, as [path, length held, UTF-16
   * units dropped from its front, tail]. Only for a client that sends `PATCH_GROWTH_HEADERS`.
   */
  grow: z.optional(
    z.array(z.tuple([PathSchema, z.int().check(z.gte(0)), z.int().check(z.gte(0)), z.string()])),
  ),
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

type Growth = [path: (string | number)[], length: number, drop: number, tail: string];

// oxlint-disable-next-line visor/comments -- Knuth-Morris-Pratt; a plain search goes quadratic on a progress bar's dots
const overlap = (before: string, after: string) => {
  const shorter = new Uint32Array(after.length);

  const extend = (matched: number, unit: number) => {
    let length = matched;

    while (length && (length === after.length || after.charCodeAt(length) !== unit)) {
      length = shorter[length - 1] ?? 0;
    }

    return after.charCodeAt(length) === unit ? length + 1 : length;
  };

  let matched = 0;

  for (let at = 1; at < after.length; at++) {
    matched = extend(matched, after.charCodeAt(at));
    shorter[at] = matched;
  }

  matched = 0;

  for (let at = 0; at < before.length; at++) matched = extend(matched, before.charCodeAt(at));

  return matched;
};

// oxlint-disable-next-line visor/comments -- Swift's JSON decoder refuses a lone surrogate
const LONE_SURROGATE = /\p{Surrogate}/u;

const textGrowth = (path: Growth[0], before: string, after: string): Growth[] | undefined => {
  const kept = after.startsWith(before) ? before.length : overlap(before, after);
  const tail = after.slice(kept);

  if (!kept || LONE_SURROGATE.test(tail)) return undefined;

  return [[path, before.length, before.length - kept, tail]];
};

const growthBetween = (path: Growth[0], before: unknown, after: unknown): Growth[] | undefined => {
  if (before === after) return [];

  if (typeof before === 'string' && typeof after === 'string') {
    return textGrowth(path, before, after);
  }

  if (typeof before !== 'object' || typeof after !== 'object' || !before || !after) {
    return undefined;
  }

  const isList = Array.isArray(before);
  const held = new Map(Object.entries(before));
  const entries = Object.entries(after);

  if (isList !== Array.isArray(after) || held.size !== entries.length) return undefined;

  const grown: Growth[] = [];

  for (const [key, entry] of entries) {
    const inside = held.has(key)
      ? growthBetween([...path, isList ? Number(key) : key], held.get(key), entry)
      : undefined;

    if (!inside) return undefined;

    grown.push(...inside);
  }

  return grown;
};

const nestedGrowth = (key: string, before: string, data: string) => {
  const grown = growthBetween([key], JSON.parse(before), JSON.parse(data));
  const parts = grown?.map((growth) => JSON.stringify(growth)).join(',');

  return parts && parts.length < data.length ? parts : undefined;
};

const patchData = (
  previous: HeldValue,
  next: HeldValue,
  { drop, from, grows }: { drop: number; from: number; grows: boolean },
) => {
  const parts: [string, string][] = [];
  const changed = [...next.keys].filter(([key, data]) => previous.keys.get(key) !== data);
  const text: string[] = [];
  const grown: string[] = [];

  const set = changed.filter(([key, data]) => {
    const before = previous.keys.get(key);
    const tail = textTail(before, data);

    if (before === undefined) return true;

    if (tail !== undefined) {
      text.push(`[${JSON.stringify(key)},${textLength(before)},${tail}]`);

      return false;
    }

    const growth = grows && !data.startsWith('"') ? nestedGrowth(key, before, data) : undefined;

    if (growth === undefined) return true;

    grown.push(growth);

    return false;
  });

  const unset = [...previous.keys.keys()].filter((key) => !next.keys.has(key));

  if (drop) parts.push(['drop', String(drop)]);

  if (from < next.items.length) {
    parts.push(['append', `{"from":${from},"items":[${next.items.slice(from).join(',')}]}`]);
  }

  if (text.length) parts.push(['text', `[${text.join(',')}]`]);

  if (grown.length) parts.push(['grow', `[${grown.join(',')}]`]);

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
  { stable = false, grows = false }: { stable?: Stable; grows?: boolean } = {},
) => {
  const next = heldValue(value, split, items, stable, previous?.ids);
  const slide = previous && slideFrom(previous.items, next.items);

  if (!previous || slide === undefined) {
    next.revision = previous ? previous.revision + 1 : 0;

    return { held: next, data: wholeData(value, split, next) };
  }

  next.revision = previous.revision;

  const data = patchData(previous, next, { ...slide, grows });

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

const grownText = (value: unknown, [path, ...change]: Growth): unknown => {
  const [key, ...rest] = path;

  if (key === undefined) {
    const [length, drop, tail] = change;

    return typeof value === 'string' && value.length === length && drop <= length
      ? value.slice(drop) + tail
      : undefined;
  }

  if (typeof value !== 'object' || value === null || !Object.hasOwn(value, key)) return undefined;

  const entries = new Map<string | number, unknown>(
    isUnknownArray(value) ? value.entries() : Object.entries(value),
  );

  const inside = grownText(entries.get(key), [rest, ...change]);

  if (inside === undefined) return undefined;

  entries.set(key, inside);

  return isUnknownArray(value) ? [...entries.values()] : Object.fromEntries(entries);
};

const withGrowth = (
  base: Record<string, unknown>,
  growth: Growth[],
  isTaken: (key: string) => boolean,
) => {
  let value: unknown = base;

  for (const [path, ...change] of growth) {
    if (isTaken(String(path[0]))) return undefined;

    value = grownText(value, [path, ...change]);
  }

  return JsonObjectSchema.safeParse(value).data;
};

export const applyPatch = (base: Record<string, unknown>, patch: unknown, split: string) => {
  const parsed = SnapshotPatchSchema.safeParse(patch);

  if (!parsed.success) return undefined;

  const { drop, append, text, grow, set, unset } = parsed.data;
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

  const isTaken = (key: string) =>
    key === split || tails.has(key) || Object.hasOwn(set, key) || removed.has(key);

  const grown = grow ? withGrowth(base, grow, isTaken) : base;

  if (!grown) return undefined;

  // Spread rather than assigned, so a key like __proto__ stays an own property, as JSON has it.
  const value = { ...grown, ...set, ...Object.fromEntries(tails), [split]: list };

  for (const key of removed) delete value[key];

  return value;
};
