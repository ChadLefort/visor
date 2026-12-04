import { BoxSchema, MAX_PICK_HTML, PickedElementSchema } from '@visor/shared/browser/browser-pick';
import type { BrowserPick } from '@visor/shared/browser/browser-pick';
import * as z from 'zod/mini';

import { connect, parseReply } from './cdp';

/** Screenshots arrive base64 encoded on the same socket, so the picker gets more room. */
const PICK_BYTES = 24_000_000;

const PICK_TIMEOUT_MS = 5 * 60_000;

const MARGIN = 24;

const HIGHLIGHT = {
  showInfo: true,
  showStyles: true,
  contentColor: { r: 111, g: 168, b: 220, a: 0.66 },
  paddingColor: { r: 147, g: 196, b: 125, a: 0.55 },
  borderColor: { r: 255, g: 229, b: 153, a: 0.66 },
  marginColor: { r: 246, g: 178, b: 107, a: 0.66 },
};

const MeasuredSchema = z.object({
  result: z.object({
    value: z.object({
      element: z.optional(PickedElementSchema),
      rect: z.optional(BoxSchema),
      viewport: BoxSchema,
      url: z.string(),
      title: z.string(),
    }),
  }),
});

type Measured = z.output<typeof MeasuredSchema>['result']['value'];

const ScreenshotSchema = z.object({ data: z.catch(z.optional(z.string()), undefined) });

const ResolvedSchema = z.object({
  object: z.object({ objectId: z.catch(z.optional(z.string()), undefined) }),
});

const InspectedSchema = z.object({ backendNodeId: z.number() });

// Runs in the page's own world, where frameworks leave their development details on elements.
// It stays plain JavaScript: Chrome receives it as text.
const MEASURE = `function (maxHtml) {
  const el = this && this.nodeType === 1 ? this : null;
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

type Cdp = Awaited<ReturnType<typeof connect>>;

const measure = async (cdp: Cdp, objectId?: string) => {
  const reply = objectId
    ? await cdp.send('Runtime.callFunctionOn', {
        objectId,
        functionDeclaration: MEASURE,
        arguments: [{ value: MAX_PICK_HTML }],
        returnByValue: true,
      })
    : await cdp.send('Runtime.evaluate', {
        expression: `(${MEASURE}).call(null, ${MAX_PICK_HTML})`,
        returnByValue: true,
      });

  return parseReply(MeasuredSchema, reply).result.value;
};

const clipFor = ({ rect, viewport }: Measured) => {
  if (!rect) return { ...viewport };

  const left = Math.max(rect.x - MARGIN, viewport.x);
  const top = Math.max(rect.y - MARGIN, viewport.y);
  const right = Math.min(rect.x + rect.width + MARGIN, viewport.x + viewport.width);
  const bottom = Math.min(rect.y + rect.height + MARGIN, viewport.y + viewport.height);

  return {
    x: left,
    y: top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
  };
};

const screenshot = async (cdp: Cdp, measured: Measured): Promise<BrowserPick> => {
  const clip = clipFor(measured);

  const shot = parseReply(
    ScreenshotSchema,
    await cdp.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 } }),
  );

  if (shot.data === undefined) throw new Error('The browser pane gave no screenshot.');

  const { rect, element } = measured;

  return {
    kind: element ? 'element' : 'view',
    url: measured.url,
    title: measured.title,
    image: shot.data,
    size: { width: clip.width, height: clip.height },
    ...(rect
      ? {
          box: {
            x: rect.x - clip.x,
            y: rect.y - clip.y,
            width: rect.width,
            height: rect.height,
          },
        }
      : {}),
    ...(element ? { element } : {}),
  };
};

export const captureView = async (url: URL, signal: AbortSignal) => {
  const cdp = await connect(url, signal, { maxBytes: PICK_BYTES });

  try {
    return await screenshot(cdp, await measure(cdp));
  } finally {
    cdp.close();
  }
};

type Picked = { backendNodeId: number } | 'cancelled';

// Chrome reports the click, or the owner pressing Escape in the page; leaving cancels too, even
// before the picker was on, and so does losing the connection.
const untilPicked = (cdp: Cdp, signal: AbortSignal) =>
  new Promise<Picked>((resolve) => {
    const done = (picked: Picked) => {
      signal.removeEventListener('abort', abandon);
      resolve(picked);
    };

    const abandon = () => done('cancelled');

    if (signal.aborted) {
      abandon();

      return;
    }

    cdp.onClose(abandon);

    cdp.on('Overlay.inspectNodeRequested', (params) => {
      const inspected = InspectedSchema.safeParse(params);

      if (inspected.success) done(inspected.data);
    });
    cdp.on('Overlay.inspectModeCanceled', abandon);
    signal.addEventListener('abort', abandon, { once: true });
  });

export const pickElement = async (url: URL, signal: AbortSignal) => {
  // Its own lifetime, so turning the picker off still works after the request goes away.
  const connection = new AbortController();
  const waiting = AbortSignal.any([signal, AbortSignal.timeout(PICK_TIMEOUT_MS)]);
  const cdp = await connect(url, connection.signal, { maxBytes: PICK_BYTES });

  try {
    await cdp.send('DOM.enable');
    await cdp.send('Overlay.enable');
    await cdp.send('Overlay.setInspectMode', { mode: 'searchForNode', highlightConfig: HIGHLIGHT });

    let picking = true;

    cdp.on('DOM.documentUpdated', () => {
      if (!picking || waiting.aborted) return;

      void cdp
        .send('Overlay.setInspectMode', { mode: 'searchForNode', highlightConfig: HIGHLIGHT })
        .catch(() => {});
    });

    const picked = await untilPicked(cdp, waiting);

    picking = false;

    await cdp.send('Overlay.setInspectMode', { mode: 'none' }).catch(() => {
      // The target can disappear before its inspection overlay is cleared.
    });

    if (picked === 'cancelled') return undefined;

    const { object } = parseReply(
      ResolvedSchema,
      await cdp.send('DOM.resolveNode', { backendNodeId: picked.backendNodeId }),
    );

    if (object.objectId === undefined) throw new Error('The picked element is gone.');

    return await screenshot(cdp, await measure(cdp, object.objectId));
  } finally {
    cdp.close();
    connection.abort();
  }
};
