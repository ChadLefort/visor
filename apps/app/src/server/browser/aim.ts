// oxlint-disable-next-line visor/comments -- how browsers hand out input
/** What is under the pointer or has the cursor when it is really inside another document, often another site's. */
export const IN_FRAME = JSON.stringify(['iframe', 'frame', 'object', 'embed']);

const STEADY_MS = 1000;
const GUARDED_MS = 2000;

// oxlint-disable-next-line visor/comments -- pages move things as the pointer arrives
/**
 * With `guard`, the next press is let through only when it lands on the element, since a menu that
 * closes as the pointer moves can put something else under it. It stops nothing for longer than the
 * press takes, so a step that is cut short never leaves the page's owner unable to click.
 */
export const AIM = `async function(guard) {
  const frame = () => new Promise((resolve) => {
    const timer = setTimeout(resolve, 100);
    requestAnimationFrame(() => { clearTimeout(timer); resolve(); });
  });
  const above = (node) => node.assignedSlot ?? node.parentNode ?? node.host ?? null;
  const labels = [...(this.labels ?? [])];
  const roots = [];
  for (let root = this.getRootNode(); root.host; root = root.host.getRootNode()) roots.push(root);
  const rootOf = (node) => node.shadowRoot ?? roots.find((root) => root.host === node);
  const through = getComputedStyle(this).pointerEvents === 'none';
  const framed = (node) => ${IN_FRAME}.includes(node?.localName);
  const lands = (node) => {
    if (framed(node)) return false;
    for (let at = node; at; at = above(at)) {
      if (at === this) return true;
      if (labels.includes(at)) return !node.closest?.('a[href], button');
    }
    return through && node.contains?.(this);
  };
  const box = () => {
    const boxes = [...this.getClientRects()].filter(({ width, height }) => width > 1 && height > 1);
    return boxes[0];
  };
  const centre = ({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 });
  const under = ({ x, y }) => {
    let at = document.elementFromPoint(x, y);
    while (at && rootOf(at)) {
      const inner = rootOf(at).elementFromPoint(x, y);
      if (!inner || inner === at) break;
      at = inner;
    }
    return at;
  };
  const inView = ({ x, y }) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight;
  const tidy = (word) => (/^[a-z][a-z0-9-]{0,30}$/.test(word ?? '') ? word : '');
  const naming = (node) => {
    for (let at = node; at && at !== document; at = above(at)) {
      const name = at.getAttribute?.('aria-label') ?? '';
      const role = tidy(at.getAttribute?.('role'));
      if (name || role) return { role: role || tidy(at.localName) || 'element', name: name.slice(0, 1000) };
    }
    return { role: node ? tidy(node.localName) || 'element' : 'page', name: '' };
  };
  const end = performance.now() + ${STEADY_MS};
  const places = ['nearest', 'center', 'start', 'end'];
  let seen;
  for (let turn = 0; performance.now() < end; ) {
    if (!this.isConnected) return { why: 'detached' };
    const found = box();
    if (!found) return { why: 'unseen' };
    const point = centre(found);
    if (!inView(point)) {
      this.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      seen = undefined;
      await frame();
      if (!inView(centre(box() ?? found))) return { why: 'unseen' };
      continue;
    }
    if (seen?.x !== point.x || seen?.y !== point.y) {
      seen = point;
      await frame();
      continue;
    }
    const top = under(point);
    if (framed(top) && (top === this || this.contains(top))) return { why: 'frame' };
    if (!top || !lands(top)) {
      if (turn === places.length) return { why: 'covered', by: naming(top) };
      this.scrollIntoView({ block: places[turn++], inline: 'nearest', behavior: 'instant' });
      seen = undefined;
      await frame();
      continue;
    }
    if (guard) {
      const press = { landed: undefined };
      const events = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'];
      const reached = (event) => {
        const [first] = event.composedPath();
        const closed = first !== this && !first.shadowRoot && rootOf(first);
        return lands(closed ? under({ x: event.clientX, y: event.clientY }) : first);
      };
      const start = performance.now();
      const watch = (event) => {
        if (press.landed === undefined) press.landed = reached(event);
        if (press.landed || performance.now() - start > ${GUARDED_MS}) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      press.stop = () => {
        for (const name of events) removeEventListener(name, watch, true);
      };
      globalThis.visorPress?.stop();
      globalThis.visorPress = press;
      for (const name of events) addEventListener(name, watch, { capture: true });
    }
    return { x: point.x, y: point.y };
  }
  return { why: 'moving' };
}`;

export const LANDED = `(() => {
  const press = globalThis.visorPress;
  press?.stop();
  delete globalThis.visorPress;
  if (!press) return 'landed';
  return press.landed === undefined ? 'unseen' : press.landed ? 'landed' : 'missed';
})()`;
