type Box = { width: number; height: number };

type Corner = { x: number; y: number };

type Hole = { left: number; top: number; width: number; height: number };

const SLICE = 'data-visor-slice';

/** What a view's masks match in place of the overlays they trace. */
export const SLICES = `[${SLICE}]`;

const length = (value: string, size: number) =>
  value.endsWith('%')
    ? (Number.parseFloat(value) / 100) * size
    : Math.max(0, Number.parseFloat(value) || 0);

const corner = (radius: string, { width, height }: Box): Corner => {
  const [x = '0', y = x] = radius.trim().split(/\s+/);

  return { x: length(x, width), y: length(y, height) };
};

// Like CSS, radii that add up past a side all shrink by the same factor.
const fitted = (corners: Corner[], { width, height }: Box) => {
  const [topLeft, topRight, bottomRight, bottomLeft] = corners;

  if (!topLeft || !topRight || !bottomRight || !bottomLeft) return [];

  const sides = [
    [width, topLeft.x + topRight.x],
    [width, bottomLeft.x + bottomRight.x],
    [height, topLeft.y + bottomLeft.y],
    [height, topRight.y + bottomRight.y],
  ];

  const scale = Math.min(1, ...sides.map(([size = 0, sum = 0]) => (sum > 0 ? size / sum : 1)));

  return corners.map(({ x, y }) => ({ x: x * scale, y: y * scale }));
};

// How far a corner's arc sits in from its side, `depth` px from its top or bottom edge.
const inset = ({ x, y }: Corner, depth: number) => {
  if (depth >= y) return 0;

  const rise = (y - depth) / y;

  return x - x * Math.sqrt(1 - rise * rise);
};

/** One rect per pixel row the corners round, plus one for the straight middle. */
const roundedRows = (box: Box, corners: Corner[]) => {
  const [topLeft, topRight, bottomRight, bottomLeft] = fitted(corners, box);

  if (!topLeft || !topRight || !bottomRight || !bottomLeft) return [];

  const rows: Hole[] = [];

  for (let top = 0; top < box.height; top += 1) {
    const height = Math.min(1, box.height - top);
    const fromTop = top + height / 2;
    const fromBottom = box.height - fromTop;
    const left = Math.max(inset(topLeft, fromTop), inset(bottomLeft, fromBottom));
    const right = Math.max(inset(topRight, fromTop), inset(bottomRight, fromBottom));
    const last = rows.at(-1);

    if (last && last.left === left && last.left + last.width === box.width - right) {
      last.height += height;
      continue;
    }

    rows.push({ left, top, width: box.width - left - right, height });
  }

  return rows;
};

const RADII = [
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomRightRadius',
  'borderBottomLeftRadius',
] as const;

const overlayHoles = ({ overlay, box: { left, top, width, height } }: Measured) => {
  if (width <= 0 || height <= 0) return [];

  const style = getComputedStyle(overlay);
  const box = { width, height };
  const corners = RADII.map((radius) => corner(style[radius], box));

  return roundedRows(box, corners).map((row) => ({
    ...row,
    left: left + row.left,
    top: top + row.top,
  }));
};

type Measured = { overlay: Element; box: DOMRect };

const inside = (inner: DOMRect, outer: DOMRect) =>
  inner.left >= outer.left &&
  inner.top >= outer.top &&
  inner.right <= outer.right &&
  inner.bottom <= outer.bottom;

// A menu or dialog filling a rounded popover would cover its corners again, so only what reaches
// past its overlay, like an arrow, is cut out too.
const outermost = (measured: Measured[]) =>
  measured.filter(
    ({ overlay, box }) =>
      !measured.some(
        (outer) =>
          outer.overlay !== overlay && outer.overlay.contains(overlay) && inside(box, outer.box),
      ),
  );

let layer: HTMLElement | undefined;

/** Where the slices go, added to the page before anything watches it for overlays. */
export const sliceLayer = () => {
  layer ??= document.createElement('div');

  if (layer.isConnected) return layer;

  layer.setAttribute('aria-hidden', 'true');
  Object.assign(layer.style, {
    position: 'fixed',
    left: '0px',
    top: '0px',
    width: '0px',
    height: '0px',
    visibility: 'hidden',
    pointerEvents: 'none',
  });
  document.body.append(layer);

  return layer;
};

const newSlice = (into: HTMLElement) => {
  const slice = document.createElement('div');

  slice.setAttribute(SLICE, '');
  slice.style.position = 'absolute';

  return into.appendChild(slice);
};

// Electrobun cuts one rectangle per element its masks match, so each overlay's rounded shape is
// traced in invisible slices for it to match instead.
export const cutSlices = (overlays: Iterable<Element>) => {
  const into = sliceLayer();

  const measured = [...overlays].map((overlay) => ({
    overlay,
    box: overlay.getBoundingClientRect(),
  }));

  const holes = outermost(measured).flatMap(overlayHoles);

  holes.forEach(({ left, top, width, height }, index) => {
    const slice = into.children.item(index) ?? newSlice(into);

    if (!(slice instanceof HTMLElement)) return;

    Object.assign(slice.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height}px`,
    });
  });

  while (into.children.length > holes.length) into.lastElementChild?.remove();
};
