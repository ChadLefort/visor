import * as z from 'zod/mini';

import { TERMINAL } from './protocol';

const rect = z.tuple([z.number(), z.number(), z.number(), z.number()]);

const SplitSchema = z.object({
  split_id: z.optional(z.nullable(z.string())),
  direction: z.string(),
  ratio: z.number(),
  before: z.unknown(),
  after: z.unknown(),
});

const NodeSchema = z.object({
  rect,
  block_id: z.optional(z.nullable(z.string())),
  split: z.optional(z.nullable(SplitSchema)),
});

type Node = z.infer<typeof NodeSchema>;

const LayerSchema = z.object({
  kind: z.string(),
  state: z.optional(z.string()),
  layout: z.nullable(z.unknown()),
  blocks: z.nullable(
    z.array(
      z.object({
        block_id: z.nullable(z.string()),
        label: z.optional(z.string()),
        creator_name: z.optional(z.string()),
      }),
    ),
  ),
});

const WindowSchema = z.object({
  window_id: z.nullable(z.string()),
  label: z.optional(z.string()),
  focused_block_id: z.optional(z.nullable(z.string())),
  zoomed_block_id: z.optional(z.nullable(z.string())),
  layers: z.nullable(z.array(LayerSchema)),
});

export const ViewSchema = z.object({
  session_id: z.nullable(z.string()),
  label: z.optional(z.string()),
  active_window_id: z.optional(z.nullable(z.string())),
  windows: z.optional(z.nullable(z.array(WindowSchema))),
});

export type View = z.infer<typeof ViewSchema>;

type Window = z.infer<typeof WindowSchema>;

const node = (value: unknown) => {
  const read = NodeSchema.safeParse(value);

  return read.success ? read.data : undefined;
};

const leaves = (value: unknown): { block: string; rect: Node['rect'] }[] => {
  const at = node(value);

  if (!at) return [];

  if (at.split) return [...leaves(at.split.before), ...leaves(at.split.after)];

  return at.block_id ? [{ block: at.block_id, rect: at.rect }] : [];
};

// Rex names an unlabelled window or block from its ID, like "Window 89abcdef", which says nothing to read.
const ownLabel = (kind: 'Window' | 'Block', id: string | null, label = '') =>
  label === `${kind} ${id?.slice(-8)}` ? '' : label;

const clamp = (value: number) => Math.min(Math.max(value, 0), 1);

const clampRect = ([x, y, width, height]: Node['rect']): Node['rect'] => [
  clamp(x),
  clamp(y),
  clamp(width),
  clamp(height),
];

/** A window's terminals in layout order, the tiled layer first, then the floating ones on top. */
const panesOf = (window: Window) =>
  (window.layers ?? [])
    .filter((layer) => layer.state !== 'minimized')
    .flatMap((layer) => {
      const terminals = new Map(
        (layer.blocks ?? [])
          .filter((block) => block.creator_name === TERMINAL.creator && block.block_id)
          .map((block) => [block.block_id, ownLabel('Block', block.block_id, block.label)]),
      );

      return leaves(layer.layout).flatMap(({ block, rect }) =>
        terminals.has(block)
          ? [
              {
                id: block,
                label: terminals.get(block) ?? '',
                rect: clampRect(rect),
                floating: layer.kind !== 'tiled',
              },
            ]
          : [],
      );
    });

type Layout =
  | { pane: string }
  | {
      split: { direction: 'horizontal' | 'vertical'; ratio: number; before: Layout; after: Layout };
    };

// oxlint-disable-next-line visor/comments
// Rex says to draw a direction it doesn't know as 'horizontal'.
const layoutOf = (value: unknown): Layout | null => {
  const at = node(value);

  if (!at?.split) return at?.block_id ? { pane: at.block_id } : null;

  const before = layoutOf(at.split.before);
  const after = layoutOf(at.split.after);

  if (!before || !after) return null;

  return {
    split: {
      direction: at.split.direction === 'vertical' ? 'vertical' : 'horizontal',
      ratio: clamp(at.split.ratio),
      before,
      after,
    },
  };
};

export const windowsOf = (view: View) =>
  (view.windows ?? []).flatMap((window) =>
    window.window_id
      ? [
          {
            id: window.window_id,
            label: ownLabel('Window', window.window_id, window.label),
            focused: window.focused_block_id ?? null,
            zoomed: window.zoomed_block_id ?? null,
            layout: layoutOf((window.layers ?? []).find((layer) => layer.kind === 'tiled')?.layout),
            panes: panesOf(window),
          },
        ]
      : [],
  );

export const focusedOf = (view: View) => {
  const windows = view.windows ?? [];
  const active = windows.find((window) => window.window_id === view.active_window_id) ?? windows[0];

  return (
    active?.focused_block_id ?? panesOf(active ?? { window_id: null, layers: [] })[0]?.id ?? null
  );
};

export const windowOf = (view: View, block: string) =>
  (view.windows ?? []).find((window) =>
    (window.layers ?? []).some((layer) =>
      (layer.blocks ?? []).some((each) => each.block_id === block),
    ),
  );

/**
 * Where a block sits in its window's layout: the split it's one side of, named by a block on the
 * other side as `session.move_block` takes an anchor. None for a block alone in its layer.
 */
export const placeOf = (window: Window, block: string) => {
  const find = (value: unknown): Place | undefined => {
    const split = node(value)?.split;

    if (!split) return undefined;

    for (const side of ['before', 'after'] as const) {
      const other = side === 'before' ? split.after : split.before;
      const anchor = side === 'before' ? leaves(other)[0]?.block : leaves(other).at(-1)?.block;

      if (node(split[side])?.block_id === block && anchor) {
        return { anchor, direction: split.direction, side, ratio: split.ratio };
      }
    }

    return find(split.before) ?? find(split.after);
  };

  return (window.layers ?? []).map((layer) => find(layer.layout)).find(Boolean);
};

type Place = { anchor: string; direction: string; side: 'before' | 'after'; ratio: number };

const span = (value: unknown, direction: string): number => {
  const at = node(value);

  if (!at?.split) return 1;

  const before = span(at.split.before, direction);
  const after = span(at.split.after, direction);

  return at.split.direction === direction ? before + after : Math.max(before, after);
};

type Balance = { direction: string; before: string; after: string; ratio: number };

/**
 * The ratios that give every pane in a window's tiled layout an even share, outer splits first,
 * each named by a pane on either side of its border as `session.resize_pane` takes it.
 */
export const balanced = (window: Window): Balance[] => {
  const tiled = (window.layers ?? []).find((layer) => layer.kind === 'tiled');
  const steps: Balance[] = [];

  const walk = (value: unknown) => {
    const split = node(value)?.split;

    if (!split) return;

    const before = span(split.before, split.direction);
    const after = span(split.after, split.direction);
    const near = leaves(split.before).at(-1)?.block;
    const far = leaves(split.after)[0]?.block;

    if (near && far) {
      steps.push({
        direction: split.direction,
        before: near,
        after: far,
        ratio: before / (before + after),
      });
    }

    walk(split.before);
    walk(split.after);
  };

  walk(tiled?.layout);

  return steps;
};
