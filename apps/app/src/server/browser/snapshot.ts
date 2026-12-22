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

/**
 * A page's element numbers, kept while its document lives so `e12` means the same element in every
 * snapshot. They come from one counter for every page and scope, so a number never names two elements.
 */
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

export type Snapshot = { lines: string[]; elements: SnapshotElement[]; truncated: boolean };

export const MAX_LINES = 400;

const MAX_TEXT = 300;
const MAX_CHARS = 60_000;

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

type Options = { interactive?: boolean; within?: string; whole?: boolean };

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

const elementLine = (
  ax: AxNode,
  role: string,
  name: string,
  { scrub, numbering, interactive, whole }: Walk,
) => {
  const props = properties(ax);
  const backend = ax.backendDOMNodeId;
  const actionable = INTERACTIVE.has(role) || (props.get('focusable') === true && name !== '');
  const shown = interactive ? actionable : actionable || name !== '' || STRUCTURE.has(role);

  if (!shown) return undefined;

  const ref =
    backend && (actionable || CLICKABLE.has(role) || (whole && STRUCTURE.has(role)))
      ? refFor(numbering, backend, role, name)
      : undefined;

  const line = [
    `- ${scrub(role).slice(0, 80)}`,
    ...(name ? [JSON.stringify(name)] : []),
    ...(ref ? [`[${ref}]`] : []),
    ...flags(role, props),
  ].join(' ');

  return { line, element: ref ? { ref, role, name, control: actionable } : undefined };
};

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
  readonly lines: string[] = [];
  readonly elements: SnapshotElement[] = [];
  readonly #whole: boolean;
  truncated = false;
  #size = 0;
  // The text line just written, which text split across inline elements joins up to a line's worth.
  #text: { depth: number; value: string } | undefined;

  constructor(whole: boolean) {
    this.#whole = whole;
  }

  add(depth: number, line: string, element?: Omit<SnapshotElement, 'at'>) {
    const indented = '  '.repeat(depth) + line;

    if (
      !this.#whole &&
      (this.lines.length === MAX_LINES || this.#size + indented.length > MAX_CHARS)
    ) {
      this.truncated = true;

      return false;
    }

    this.#text = undefined;

    if (element) this.elements.push({ ...element, at: this.lines.length });

    this.lines.push(indented);
    this.#size += indented.length + 1;

    return true;
  }

  endText() {
    this.#text = undefined;
  }

  text(depth: number, value: string) {
    const last = this.#text;
    const joined = last?.depth === depth && last.value.length + value.length < MAX_TEXT;
    const previous = joined ? this.lines.pop() : undefined;

    if (previous !== undefined) this.#size -= previous.length + 1;

    const merged = joined ? `${last.value} ${value}` : value;

    if (this.add(depth, `- text ${JSON.stringify(merged)}`)) {
      this.#text = { depth, value: merged };

      return true;
    }

    if (previous !== undefined) this.lines.push(previous);

    return false;
  }
}

type Walk = {
  scrub: Scrub;
  numbering: Numbering;
  interactive: boolean;
  whole: boolean;
  out: Writer;
};

const writeNode = (
  walk: Walk,
  ax: AxNode,
  role: string,
  name: string,
  { depth, parentName }: Visit,
) => {
  const { interactive, out } = walk;

  if (role === 'StaticText') {
    return !interactive && name !== '' && !alreadySaid(parentName, name) && out.text(depth, name);
  }

  if (ax.ignored || role === 'RootWebArea') return false;

  const element = elementLine(ax, role, name, walk);

  return element !== undefined && out.add(depth, element.line, element.element);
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
  { interactive = false, within, whole = false }: Options = {},
): Snapshot => {
  const byId = new Map<string, AxNode>();

  for (const ax of tree) if (ax.nodeId !== undefined) byId.set(ax.nodeId, ax);

  const walk: Walk = { scrub, numbering, interactive, whole, out: new Writer(whole) };
  const seen = new Set<string>();

  const stack: Visit[] = startingPoints(byId, numbering, within)
    .reverse()
    .map((id) => ({ id, depth: 0, parentName: '' }));

  while (stack.length && !walk.out.truncated) {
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
    const depth = written && !interactive ? visit.depth + 1 : visit.depth;
    const parentName = written ? name : visit.parentName;

    for (const child of ax.childIds.toReversed()) stack.push({ id: child, depth, parentName });
  }

  const { lines, elements, truncated } = walk.out;

  return { lines, elements, truncated };
};

/**
 * What changed between two snapshots of one document. Numbers stay with their elements, so
 * nearly every line is unique and counting lines in and out is enough; a line-ordering diff
 * library would only add the positions, which the agent doesn't act on.
 */
export const changedLines = (previous: string[], current: string[]) => {
  const counts = new Map<string, number>();

  for (const line of previous) counts.set(line, (counts.get(line) ?? 0) + 1);

  const added: string[] = [];

  for (const line of current) {
    const left = counts.get(line) ?? 0;

    if (left) counts.set(line, left - 1);
    else added.push(line);
  }

  const removed = previous.filter((line) => {
    const left = counts.get(line) ?? 0;

    if (!left) return false;

    counts.set(line, left - 1);

    return true;
  });

  return { added, removed };
};
