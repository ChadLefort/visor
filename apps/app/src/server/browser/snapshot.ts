import { PositiveIdSchema } from '@visor/shared/shown-text';
import { LooseFlagSchema, looseList } from '@visor/shared/wire';
import * as z from 'zod/mini';

const AxTextSchema = z.catch(z.object({ value: z.catch(z.optional(z.string()), undefined) }), {});

const AxPropertySchema = z.catch(
  z.optional(
    z.object({
      name: z.string(),
      value: z.catch(z.object({ value: z.optional(z.unknown()) }), { value: undefined }),
    }),
  ),
  undefined,
);

export const AxNodeSchema = z.object({
  nodeId: z.catch(z.optional(z.string()), undefined),
  ignored: LooseFlagSchema,
  role: AxTextSchema,
  name: AxTextSchema,
  value: AxTextSchema,
  backendDOMNodeId: z.catch(z.optional(PositiveIdSchema), undefined),
  childIds: z.pipe(
    looseList(z.catch(z.optional(z.string()), undefined)),
    z.transform((ids) => ids.flatMap((id) => (id === undefined ? [] : [id]))),
  ),
  properties: looseList(AxPropertySchema),
});

export type AxNode = z.output<typeof AxNodeSchema>;

type Scrub = (value: string) => string;

export type Numbering = {
  document: string;
  counter: { next: number };
  byBackend: Map<number, string>;
  elements: Map<string, { backend: number; role: string; name: string }>;
  lines?: string[];
  view?: string;
};

export type SnapshotElement = {
  ref: string;
  role: string;
  name: string;
  control: boolean;
  at: number;
};

export type SnapshotItem = {
  depth: number;
  role: string;
  name: string;
  ref?: string;
  flags: string[];
  control: boolean;
};

export type Snapshot = { items: SnapshotItem[]; lines: string[]; elements: SnapshotElement[] };

const MAX_TEXT = 300;

// Chrome's own text layout and list bullets repeat what their parents say.
const SKIPPED = new Set(['InlineTextBox', 'LineBreak', 'ListMarker']);

const INTERACTIVE = new Set([
  'button',
  'checkbox',
  'combobox',
  'link',
  'listbox',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'textbox',
  'treeitem',
]);

const STRUCTURE = new Set([
  'alertdialog',
  'article',
  'banner',
  'cell',
  'columnheader',
  'complementary',
  'contentinfo',
  'dialog',
  'form',
  'grid',
  'heading',
  'list',
  'main',
  'menu',
  'menubar',
  'navigation',
  'row',
  'rowheader',
  'search',
  'table',
  'tablist',
  'tabpanel',
  'toolbar',
  'tree',
]);

const CLICKABLE = new Set(['cell', 'gridcell', 'row', 'listitem', 'image', 'heading']);

const CONTAINERS = new Set(['cell', 'gridcell', 'row', 'listitem']);

const BLOCKS = new Set(['listitem', 'paragraph']);

const STATES = ['checked', 'pressed', 'expanded', 'selected', 'disabled', 'required'] as const;

const properties = (ax: AxNode) => {
  const found = new Map<string, unknown>();

  for (const property of ax.properties) {
    if (property) found.set(property.name, property.value.value);
  }

  return found;
};

const flags = (role: string, props: Map<string, unknown>) => {
  const level = props.get('level');
  const shown = role === 'heading' && typeof level === 'number' ? [`level=${level}`] : [];

  for (const state of STATES) {
    const value = props.get(state);

    if (value === true || value === 'true') shown.push(state);
    else if (value === 'mixed') shown.push(`${state}=mixed`);
    else if (state === 'expanded' && (value === false || value === 'false')) {
      shown.push('collapsed');
    }
  }

  return shown;
};

const refFor = (numbering: Numbering, backend: number, role: string, name: string) => {
  const ref = numbering.byBackend.get(backend) ?? `e${numbering.counter.next++}`;

  numbering.byBackend.set(backend, ref);
  numbering.elements.set(ref, { backend, role, name });

  return ref;
};

type Visit = { id: string; depth: number; parentName: string };

const alreadySaid = (parentName: string, text: string) => parentName.includes(text);

type Options = { within?: string };

const nameOf = (ax: AxNode, role: string, byId: Map<string, AxNode>, scrub: Scrub) => {
  const raw = ax.name.value;

  if (raw === undefined || role.startsWith('Layout')) return '';

  if (
    CONTAINERS.has(role) &&
    ax.childIds.some((child) => {
      const childRole = byId.get(child)?.role.value;

      return childRole !== undefined && !SKIPPED.has(childRole) && childRole !== 'StaticText';
    })
  ) {
    return '';
  }

  // Scrubbed as the page has it, so a secret with other spacing can't slip past.
  return scrub(raw).replaceAll(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
};

const elementOf = (ax: AxNode, role: string, name: string, { scrub, numbering }: Walk) => {
  const props = properties(ax);
  const backend = ax.backendDOMNodeId;
  const actionable = INTERACTIVE.has(role) || (props.get('focusable') === true && name !== '');

  if (!actionable && name === '' && !STRUCTURE.has(role)) return undefined;

  const ref =
    backend && (actionable || CLICKABLE.has(role) || STRUCTURE.has(role))
      ? refFor(numbering, backend, role, name)
      : undefined;

  return {
    role: scrub(role).slice(0, 80),
    name,
    ref,
    flags: flags(role, props),
    control: actionable,
  };
};

const lineOf = ({ depth, role, name, ref, flags: shown }: SnapshotItem) =>
  [
    `${'  '.repeat(depth)}- ${role}`,
    ...(name ? [JSON.stringify(name)] : []),
    ...(ref ? [`[${ref}]`] : []),
    ...shown,
  ].join(' ');

const startingPoints = (byId: Map<string, AxNode>, numbering: Numbering, within?: string) => {
  if (within) {
    const backend = numbering.elements.get(within)?.backend;
    const found = [...byId].find(([, ax]) => backend && ax.backendDOMNodeId === backend);

    if (!found) throw new Error('Unknown element. Take a fresh snapshot of the whole page.');

    return [found[0]];
  }

  const children = new Set<string>();

  for (const ax of byId.values()) {
    for (const child of ax.childIds) children.add(child);
  }

  return [...byId.keys()].filter((id) => !children.has(id));
};

class Writer {
  readonly items: SnapshotItem[] = [];
  #joinable = false;

  add(item: SnapshotItem) {
    this.items.push(item);
    this.#joinable = false;
  }

  endText() {
    this.#joinable = false;
  }

  text(depth: number, value: string) {
    const last = this.#joinable ? this.items.at(-1) : undefined;

    if (last?.depth === depth && last.name.length + value.length < MAX_TEXT) {
      last.name = `${last.name} ${value}`;

      return;
    }

    this.items.push({ depth, role: 'text', name: value, flags: [], control: false });
    this.#joinable = true;
  }
}

type Walk = { scrub: Scrub; numbering: Numbering; out: Writer };

const writeNode = (
  walk: Walk,
  ax: AxNode,
  role: string,
  name: string,
  { depth, parentName }: Visit,
) => {
  const { out } = walk;

  if (role === 'StaticText') {
    if (name === '' || alreadySaid(parentName, name)) return false;

    out.text(depth, name);

    return true;
  }

  if (ax.ignored || role === 'RootWebArea') return false;

  const element = elementOf(ax, role, name, walk);

  if (element) out.add({ depth, ...element });

  return element !== undefined;
};

/**
 * Writes the accessibility tree as indented lines, one element each:
 * `- button "Save" [e4] disabled`. Names are JSON strings, so page text can't forge a line.
 * Unnamed wrappers are left out and their children move up a level.
 */
export const formatTree = (
  tree: AxNode[],
  hiddenNodes: Set<string>,
  scrub: Scrub,
  numbering: Numbering,
  { within }: Options = {},
): Snapshot => {
  const byId = new Map<string, AxNode>();

  for (const ax of tree) if (ax.nodeId !== undefined) byId.set(ax.nodeId, ax);

  const walk: Walk = { scrub, numbering, out: new Writer() };
  const seen = new Set<string>();

  const stack: Visit[] = startingPoints(byId, numbering, within)
    .reverse()
    .map((id) => ({ id, depth: 0, parentName: '' }));

  while (stack.length) {
    const visit = stack.pop();

    if (!visit) break;

    const ax = byId.get(visit.id);
    const role = ax?.role.value;

    if (!ax || seen.has(visit.id) || hiddenNodes.has(visit.id)) continue;

    seen.add(visit.id);

    if (role === undefined || SKIPPED.has(role)) continue;

    if (BLOCKS.has(role)) walk.out.endText();

    const name = nameOf(ax, role, byId, scrub);
    const written = writeNode(walk, ax, role, name, visit);
    const depth = written ? visit.depth + 1 : visit.depth;
    const parentName = written ? name : visit.parentName;

    for (const child of ax.childIds.toReversed()) stack.push({ id: child, depth, parentName });
  }

  const { items } = walk.out;

  return {
    items,
    lines: items.map(lineOf),
    elements: items.flatMap(({ ref, role, name, control }, at) =>
      ref ? [{ ref, role, name, control, at }] : [],
    ),
  };
};
