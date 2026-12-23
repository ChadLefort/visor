import * as z from 'zod/mini';

export const BoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

export const PickedSourceSchema = z.object({
  framework: z.enum(['React', 'Vue', 'Svelte', 'Angular']),
  /** Outermost first, like App › Settings › SaveButton. */
  components: z.array(z.string()),
  file: z.optional(z.string()),
});

export type PickedSource = z.infer<typeof PickedSourceSchema>;

export const PickedElementSchema = z.object({
  selector: z.string(),
  html: z.string(),
  text: z.string(),
  styles: z.record(z.string(), z.string()),
  source: z.optional(PickedSourceSchema),
});

export type PickedElement = z.infer<typeof PickedElementSchema>;

export const BrowserPickSchema = z.object({
  kind: z.enum(['element', 'view']),
  url: z.string(),
  title: z.string(),
  /** PNG, base64 without a data URL prefix. */
  image: z.string(),
  /** The screenshot's size in CSS pixels; the image itself may be larger on a dense display. */
  size: z.object({ width: z.number(), height: z.number() }),
  box: z.optional(BoxSchema),
  element: z.optional(PickedElementSchema),
});

export type BrowserPick = z.infer<typeof BrowserPickSchema>;

export const MAX_PICKS = 4;

export const MAX_PICK_HTML = 1500;

// oxlint-disable-next-line visor/comments -- Chrome runs it in the page's world and takes it as text
// Runs in the page's own world, where frameworks leave their development details on elements.
// It stays plain JavaScript: Chrome receives it as text.
export const PICK_MEASURE = `function (maxHtml) {
  // Chrome gives a ::before or ::after as an object of its own, which only knows the element it belongs to.
  const node = window.CSSPseudoElement && this instanceof CSSPseudoElement ? this.element : this;
  const el = node && node.nodeType === 1 ? node : null;
  // An element in a same-origin frame measures from the top page, which is what the screenshot shows.
  let top = window;
  let offsetX = 0;
  let offsetY = 0;
  try {
    while (top.frameElement) {
      const frame = top.frameElement.getBoundingClientRect();
      offsetX += frame.left + top.frameElement.clientLeft;
      offsetY += frame.top + top.frameElement.clientTop;
      top = top.parent;
    }
  } catch { /* Cross-origin frames stop inspection at the last accessible parent. */ }
  const viewport = { x: top.scrollX, y: top.scrollY, width: top.innerWidth, height: top.innerHeight };
  const page = { viewport, url: top.location.href, title: top.document.title };

  if (!el) return page;

  const part = (node) => {
    if (node.id) return '#' + CSS.escape(node.id);
    const tag = node.localName;
    const classes = [...node.classList].slice(0, 2).map((name) => '.' + CSS.escape(name)).join('');
    const parent = node.parentElement;
    const same = parent ? [...parent.children].filter((child) => child.localName === tag) : [];
    return tag + classes + (same.length > 1 ? ':nth-of-type(' + (same.indexOf(node) + 1) + ')' : '');
  };
  const path = [];
  for (let node = el; node && node.nodeType === 1 && path.length < 5; node = node.parentElement) {
    path.unshift(part(node));
    if (node.id) break;
  }

  const style = getComputedStyle(el);
  const names = ['display', 'position', 'width', 'height', 'margin', 'padding', 'gap', 'color',
    'background-color', 'font-family', 'font-size', 'font-weight', 'line-height', 'border',
    'border-radius'];
  const styles = {};
  for (const name of names) {
    const value = style.getPropertyValue(name);
    if (value && value !== 'none' && value !== 'normal' && value !== '0px') styles[name] = value;
  }

  const html = el.outerHTML.length > maxHtml ? el.outerHTML.slice(0, maxHtml) + '\\n…' : el.outerHTML;
  const text = (el.innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 200);

  // Routers, Suspense and providers wrap every component; they say nothing about this one.
  const internal = /^(Lazy|Suspense|Fragment|StrictMode|Profiler|Outlet\\w*|Match\\w*|Router\\w*|\\w*Provider|\\w*Context|\\w*Boundary)$/;
  const named = (type) => {
    const name = type && (type.displayName || type.name || (type.render && (type.render.displayName || type.render.name)));
    return name && !internal.test(name) ? name : undefined;
  };
  // A stack points into the compiled module, whose lines aren't the source's, so only its file.
  const fromStack = (stack) => {
    const lines = String(stack || '').split('\\n');
    for (const line of lines) {
      const match = line.match(/(https?:\\/\\/[^\\s)]+?):\\d+:\\d+/);
      if (match && !/node_modules|react-dom|react\\.|chunk-|\\.vite\\/deps/.test(match[1]))
        return new URL(match[1]).pathname.replace(/^\\/@fs/, '');
    }
  };
  const react = () => {
    let node = el;
    let fiber;
    for (; node && !fiber; node = node.parentElement) {
      const key = Object.keys(node).find((name) => name.startsWith('__reactFiber$'));
      if (key) fiber = node[key];
    }
    if (!fiber) return;
    const components = [];
    let file;
    for (let at = fiber; at && components.length < 6; at = at.return) {
      const name = typeof at.type === 'string' ? undefined : named(at.type);
      if (!name) continue;
      components.unshift(name);
      if (!file && at._debugSource) file = at._debugSource.fileName + ':' + at._debugSource.lineNumber;
      if (!file && at._debugStack) file = fromStack(at._debugStack.stack);
    }
    if (!file && fiber._debugSource) file = fiber._debugSource.fileName + ':' + fiber._debugSource.lineNumber;
    if (!file && fiber._debugStack) file = fromStack(fiber._debugStack.stack);
    return { framework: 'React', components, file };
  };
  const vue = () => {
    for (let node = el; node; node = node.parentElement) {
      const instance = node.__vueParentComponent || (node.__vue__ && { type: node.__vue__.$options, parent: null });
      if (!instance) continue;
      const components = [];
      let file;
      for (let at = instance; at && components.length < 6; at = at.parent) {
        const type = at.type || {};
        const name = type.name || type.__name || (type.__file && type.__file.split('/').pop().replace(/\\.vue$/, ''));
        if (name) components.unshift(name);
        if (!file && type.__file) file = type.__file;
      }
      return { framework: 'Vue', components, file };
    }
  };
  const svelte = () => {
    for (let node = el; node; node = node.parentElement) {
      const meta = node.__svelte_meta;
      if (meta && meta.loc) return { framework: 'Svelte', components: [], file: meta.loc.file + ':' + meta.loc.line };
    }
  };
  const angular = () => {
    const ng = window.ng;
    const component = ng && ng.getOwningComponent && ng.getOwningComponent(el);
    if (component) return { framework: 'Angular', components: [component.constructor.name] };
  };
  let source;
  for (const find of [react, vue, svelte, angular]) {
    try { source = find(); } catch { /* Page framework internals may be absent or throw while the page changes. */ source = undefined; }
    if (source) break;
  }

  const box = el.getBoundingClientRect();
  return {
    ...page,
    element: { selector: path.join(' > '), html, text, styles, ...(source ? { source } : {}) },
    rect: {
      x: box.x + offsetX + top.scrollX,
      y: box.y + offsetY + top.scrollY,
      width: box.width,
      height: box.height,
    },
  };
}`;

const attribute = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

const unattribute = (value: string) => value.replaceAll('&quot;', '"').replaceAll('&amp;', '&');

const sourceLines = (source?: PickedSource) =>
  source
    ? [
        ...(source.file ? [`Source: ${source.file}`] : []),
        ...(source.components.length
          ? [`Components (${source.framework}): ${source.components.join(' › ')}`]
          : []),
      ]
    : [];

const elementLines = (element: PickedElement) => [
  `Selector: ${element.selector}`,
  ...sourceLines(element.source),
  ...(element.text ? [`Text: ${element.text}`] : []),
  `Styles: ${Object.entries(element.styles)
    .map(([name, value]) => `${name}: ${value}`)
    .join('; ')}`,
  'HTML:',
  element.html,
];

export const selectorName = (selector: string) =>
  (selector.split(' > ').at(-1) ?? selector).replace(/:nth-of-type\(\d+\)$/, '');

const TAG = 'browser-pick';

export const pickMessage = ({ kind, url, title, element }: BrowserPick) => {
  const body = element
    ? elementLines(element)
    : ['A screenshot of the page as it looks in the browser pane.'];

  // A page can't end the block early.
  const safe = body.join('\n').replaceAll(`</${TAG}>`, `<\\/${TAG}>`);

  return `<${TAG} kind="${kind}" page="${attribute(url)}" title="${attribute(title)}">\n${safe}\n</${TAG}>`;
};

export type MessagePick = {
  kind: BrowserPick['kind'];
  page: string;
  title: string;
  selector?: string;
  source?: string;
  details: string;
};

const BLOCK = new RegExp(
  `<${TAG} kind="(element|view)" page="([^"]*)" title="([^"]*)">\\n([\\s\\S]*?)\\n</${TAG}>`,
  'g',
);

const line = (details: string, label: string) =>
  details
    .split('\n')
    .find((entry) => entry.startsWith(`${label}: `))
    ?.slice(label.length + 2);

export const messagePicks = (text: string) => {
  const picks: MessagePick[] = [];

  const rest = text.replace(
    BLOCK,
    (_block, kind: string, page: string, title: string, details: string) => {
      picks.push({
        kind: kind === 'view' ? 'view' : 'element',
        page: unattribute(page),
        title: unattribute(title),
        selector: line(details, 'Selector'),
        source: line(details, 'Source'),
        details,
      });

      return '';
    },
  );

  return { text: rest.trim(), picks };
};

export const pickHost = (page: string) => {
  const url = URL.parse(page);

  return url?.host ? `${url.host}${url.pathname === '/' ? '' : url.pathname}` : page;
};

export const pickFileName = (source?: string) => source?.split('/').pop() || undefined;

export type PickDetailRow = { label: string; value: string };

export type ParsedPickDetails = {
  visibleRows: PickDetailRow[];
  framework?: string;
  html?: string;
};

const COMPONENTS_LABEL = /^Components \((\w+)\)$/;

export const pickDetailLabel = (label: string) =>
  COMPONENTS_LABEL.test(label) ? 'Components' : label;

export const parsePickDetails = (details: string): ParsedPickDetails => {
  const lines = details.split('\n');
  const htmlIndex = lines.indexOf('HTML:');
  const head = htmlIndex === -1 ? lines : lines.slice(0, htmlIndex);

  const rows = head.flatMap((entry) => {
    const split = entry.indexOf(': ');

    return split > 0 ? [{ label: entry.slice(0, split), value: entry.slice(split + 2) }] : [];
  });

  const framework = rows.map((row) => COMPONENTS_LABEL.exec(row.label)?.[1]).find(Boolean);
  const html = htmlIndex === -1 ? undefined : lines.slice(htmlIndex + 1).join('\n');

  return {
    visibleRows: rows.filter((row) => row.label !== 'Source'),
    ...(framework ? { framework } : {}),
    ...(html === undefined ? {} : { html }),
  };
};

// A pick's screenshot is sent after the owner's own images, so the last ones are the picks'.
export const splitMessagePicks = <T>(
  text: string,
  images: readonly T[],
): { text: string; images: T[]; picks: (MessagePick & { image?: T })[] } => {
  const parsed = messagePicks(text);

  if (parsed.picks.length === 0) return { text, images: [...images], picks: [] };

  const own = images.length - parsed.picks.length;

  return {
    text: parsed.text,
    images: images.slice(0, Math.max(own, 0)),
    picks: parsed.picks.map((pick, index) => ({
      ...pick,
      ...(own + index >= 0 ? { image: images[own + index] } : {}),
    })),
  };
};
