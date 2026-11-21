import * as z from 'zod/mini';

const TERMINAL_CREATOR = 'com.superlogical.terminal';

const rect = z.tuple([z.number(), z.number(), z.number(), z.number()]);

const SplitSchema = z.object({
  split_id: z.optional(z.nullable(z.string())),
  direction: z.string(),
  ratio: z.number(),
  before: z.unknown(),
  after: z.unknown(),
});

// One node of a layout tree; its two sides are read the same way as they're walked.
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

/** A session as `session.view` gives it. */
export const ViewSchema = z.object({
  session_id: z.nullable(z.string()),
  label: z.optional(z.string()),
  active_window_id: z.optional(z.nullable(z.string())),
  windows: z.nullable(z.array(WindowSchema)),
});

export type View = z.infer<typeof ViewSchema>;

type Window = z.infer<typeof WindowSchema>;

const node = (value: unknown) => {
  const read = NodeSchema.safeParse(value);

  return read.success ? read.data : undefined;
};

/** Every leaf of a layout, with its place in the window. */
const leaves = (value: unknown): { block: string; rect: Node['rect'] }[] => {
  const at = node(value);

  if (!at) return [];

  if (at.split) return [...leaves(at.split.before), ...leaves(at.split.after)];

  return at.block_id ? [{ block: at.block_id, rect: at.rect }] : [];
};

const clamp = (value: number) => Math.min(Math.max(value, 0), 1);

/** A window's terminals in layout order, the tiled layer first, then the floating ones on top. */
const panesOf = (window: Window) =>
  (window.layers ?? [])
    .filter((layer) => layer.state !== 'minimized')
    .flatMap((layer) => {
      const terminals = new Map(
        (layer.blocks ?? [])
          .filter((block) => block.creator_name === TERMINAL_CREATOR && block.block_id)
          .map((block) => [block.block_id, block.label ?? '']),
      );

      return leaves(layer.layout).flatMap(({ block, rect }) =>
        terminals.has(block)
          ? [
              {
                id: block,
                label: terminals.get(block) ?? '',
                rect: rect.map(clamp) as [number, number, number, number],
                floating: layer.kind !== 'tiled',
              },
            ]
          : [],
      );
    });

// Rex names an unlabelled window from its ID, like "Window 89abcdef", which says nothing to read.
const ownLabel = (window: Window) => {
  const label = window.label ?? '';

  return label === `Window ${window.window_id?.slice(-8)}` ? '' : label;
};

/** A session's windows as the phone draws them. */
export const windowsOf = (view: View) =>
  (view.windows ?? []).flatMap((window) =>
    window.window_id
      ? [
          {
            id: window.window_id,
            label: ownLabel(window),
            focused: window.focused_block_id ?? null,
            zoomed: window.zoomed_block_id ?? null,
            panes: panesOf(window),
          },
        ]
      : [],
  );

/** The pane Rex would type into now: the active window's focused one. */
export const focusedOf = (view: View) => {
  const windows = view.windows ?? [];
  const active = windows.find((window) => window.window_id === view.active_window_id) ?? windows[0];

  return (
    active?.focused_block_id ?? panesOf(active ?? { window_id: null, layers: [] })[0]?.id ?? null
  );
};

/** The window holding a block. */
export const windowOf = (view: View, block: string) =>
  (view.windows ?? []).find((window) =>
    (window.layers ?? []).some((layer) =>
      (layer.blocks ?? []).some((each) => each.block_id === block),
    ),
  );

/** How many panes a node spans across a direction, so each gets an even share. */
const span = (value: unknown, direction: string): number => {
  const at = node(value);

  if (!at?.split) return 1;

  const before = span(at.split.before, direction);
  const after = span(at.split.after, direction);

  return at.split.direction === direction ? before + after : Math.max(before, after);
};

export type Balance = { direction: string; before: string; after: string; ratio: number };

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

    if (near && far)
      steps.push({
        direction: split.direction,
        before: near,
        after: far,
        ratio: before / (before + after),
      });

    walk(split.before);
    walk(split.after);
  };

  walk(tiled?.layout);

  return steps;
};
