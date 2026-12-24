import * as z from 'zod/mini';

import { applyPatch, SnapshotPatchSchema, StreamSnapshotSchema } from './snapshot-patch';

export type SnapshotPatch = z.infer<typeof SnapshotPatchSchema>;

type Snapshot = Record<string, unknown>;

// oxlint-disable-next-line visor/comments -- a reply patches the conversation once per token
// Only what a patch changes is checked, against those keys' own schemas, so a long conversation
// isn't checked whole for every token of a reply. The rest was checked when it arrived.
const checkedPatch = (
  schema: z.core.$ZodObject,
  base: Record<string, unknown>,
  patch: SnapshotPatch,
  split: string,
) => {
  const { shape, catchall } = schema._zod.def;

  const fieldOf = (key: string) => (Object.hasOwn(shape, key) ? shape[key] : catchall);

  const list = fieldOf(split);
  const items = patch.append && list && z.safeParse(list, patch.append.items);

  if (items && !items.success) return undefined;

  const append = patch.append && items && { from: patch.append.from, items: items.data };

  const next = applyPatch(base, { ...patch, append }, split);

  if (!next) return undefined;

  const changed = new Set([
    ...Object.keys(patch.set),
    ...(patch.text ?? []).map(([key]) => key),
    ...(patch.grow ?? []).map(([[key]]) => String(key)),
    ...patch.unset,
  ]);

  changed.delete(split);

  for (const key of changed) {
    const field = fieldOf(key);
    const parsed = field && z.safeParse(field, next[key]);

    if (parsed && !parsed.success) return undefined;

    if (parsed?.data === undefined) delete next[key];
    else next[key] = parsed.data;
  }

  return next;
};

type HeldChange = { previous?: Snapshot; patch?: SnapshotPatch; next: Snapshot };

// oxlint-disable-next-line visor/comments -- the wire contract with the server
/**
 * Rebuilds a stream's value from its last whole one and the patches since. An answer of undefined
 * means one was missed or malformed, so the stream has to open again for a whole value.
 */
export const heldSnapshot = (schema: z.core.$ZodObject, split: string) => {
  let revision = -1;
  let held: Snapshot | undefined;

  const reset = () => {
    revision = -1;
    held = undefined;
  };

  const whole = (value: unknown): HeldChange | undefined => {
    const parsed = StreamSnapshotSchema.safeParse(value);

    const checked =
      parsed.success && parsed.data.revision === revision + 1
        ? z.safeParse(schema, parsed.data.value)
        : undefined;

    if (!parsed.success || !checked?.success) return undefined;

    revision = parsed.data.revision;
    held = checked.data;

    return { next: held };
  };

  const patch = (value: unknown): HeldChange | undefined => {
    const parsed = SnapshotPatchSchema.safeParse(value);
    const previous = held;

    const next =
      previous && parsed.success && parsed.data.revision === revision + 1
        ? checkedPatch(schema, previous, parsed.data, split)
        : undefined;

    if (!next || !parsed.success) return undefined;

    revision = parsed.data.revision;
    held = next;

    return { previous, patch: parsed.data, next };
  };

  return { reset, whole, patch };
};
