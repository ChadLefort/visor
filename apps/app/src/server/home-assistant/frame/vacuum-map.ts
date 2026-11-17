import type { FrameVacuumMap } from '@visor/shared/frame-vacuum';

import type { Rgba } from '@/server/images/png';

/** A room as Roborock's map gives it: its number, name and bounds in the vacuum's millimetres. */
type MapRoom = { number: number; name: string; x0: number; y0: number; x1: number; y1: number };

type Point = { x: number; y: number };

/** What Home Assistant's map image reports beside its picture. */
export type MapAttributes = {
  rooms?: Record<string, MapRoom>;
  calibration_points?: { vacuum: Point; map: Point }[];
};

// The map parser's default room colors (vacuum-map-parser-base), by room number, repeating after 16.
const ROOM_COLORS = [
  [240, 178, 122],
  [133, 193, 233],
  [217, 136, 128],
  [52, 152, 219],
  [205, 97, 85],
  [243, 156, 18],
  [88, 214, 141],
  [245, 176, 65],
  [252, 212, 81],
  [72, 201, 176],
  [84, 153, 199],
  [133, 193, 233],
  [245, 176, 65],
  [82, 190, 128],
  [72, 201, 176],
  [165, 105, 189],
];

// Walls, old and new, and what the robot can't reach under, all drawn as walls.
const WALLS = new Set(['93,109,126', '100,196,254']);
const ROBOT = '255,255,255';

const OUTSIDE = -1;
const UNKNOWN = -2;
const WALL = -3;

/** Room cells by letter: 52 rooms at most, as many as Roborock maps. */
const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** The map's grid at most this many cells across or down. */
const CELLS = 220;

type Placed = MapRoom & {
  color: string;
  box: { left: number; top: number; right: number; bottom: number };
};

// The first calibration point, and millimetres to pixels from the spans to the other two.
const calibration = (points: NonNullable<MapAttributes['calibration_points']>) => {
  const [origin, across, down] = points;

  if (!origin || !across || !down) return undefined;

  return {
    origin,
    scaleX: (across.map.x - origin.map.x) / (across.vacuum.x - origin.vacuum.x),
    scaleY: (down.map.y - origin.map.y) / (down.vacuum.y - origin.vacuum.y),
  };
};

const toPixels = (points: NonNullable<MapAttributes['calibration_points']>) => {
  const scale = calibration(points);

  if (!scale) return undefined;

  const { origin, scaleX, scaleY } = scale;

  return (x: number, y: number): Point => ({
    x: origin.map.x + (x - origin.vacuum.x) * scaleX,
    y: origin.map.y + (y - origin.vacuum.y) * scaleY,
  });
};

const fromPixels = (points: NonNullable<MapAttributes['calibration_points']>) => {
  const scale = calibration(points);

  if (!scale) return undefined;

  const { origin, scaleX, scaleY } = scale;

  return (x: number, y: number): Point => ({
    x: origin.vacuum.x + (x - origin.map.x) / scaleX,
    y: origin.vacuum.y + (y - origin.map.y) / scaleY,
  });
};

/** A drawn map, and where a point on it is in the vacuum's own millimetres. */
export type DrawnMap = { map: FrameVacuumMap; toVacuum: (x: number, y: number) => Point };

const placeRooms = (attributes: MapAttributes) => {
  const project = attributes.calibration_points && toPixels(attributes.calibration_points);

  if (!project || !attributes.rooms) return [];

  return Object.values(attributes.rooms)
    .filter((room) => Number.isInteger(room.number) && room.number > 0)
    .slice(0, LETTERS.length)
    .map((room): Placed => {
      const a = project(room.x0, room.y0);
      const b = project(room.x1, room.y1);

      return {
        ...room,
        color: (ROOM_COLORS[(room.number - 1) % ROOM_COLORS.length] ?? []).join(','),
        box: {
          left: Math.min(a.x, b.x),
          top: Math.min(a.y, b.y),
          right: Math.max(a.x, b.x),
          bottom: Math.max(a.y, b.y),
        },
      };
    });
};

// Of the rooms drawn in this color, the one whose bounds hold the pixel, else the nearest.
const roomAt = (rooms: Placed[], candidates: number[], x: number, y: number) => {
  if (candidates.length === 1) return candidates[0] ?? UNKNOWN;

  let best = UNKNOWN;
  let bestDistance = Infinity;

  for (const index of candidates) {
    const { box } = rooms[index] as Placed;
    const dx = Math.max(box.left - x, 0, x - box.right);
    const dy = Math.max(box.top - y, 0, y - box.bottom);
    const distance = dx * dx + dy * dy;

    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }

  return best;
};

const classify = ({ width, height, pixels }: Rgba, rooms: Placed[]) => {
  const byColor = new Map<string, number[]>();

  rooms.forEach((room, index) =>
    byColor.set(room.color, [...(byColor.get(room.color) ?? []), index]),
  );

  const labels = new Int16Array(width * height);
  const robot: Point[] = [];

  for (let i = 0; i < width * height; i++) {
    const at = i * 4;
    const x = i % width;
    const y = Math.floor(i / width);

    if ((pixels[at + 3] ?? 0) === 0) {
      labels[i] = OUTSIDE;
      continue;
    }

    const color = `${pixels[at]},${pixels[at + 1]},${pixels[at + 2]}`;
    const candidates = byColor.get(color);

    if (color === ROBOT) robot.push({ x, y });

    labels[i] = WALLS.has(color) ? WALL : candidates ? roomAt(rooms, candidates, x, y) : UNKNOWN;
  }

  return { labels, robot };
};

// The path, carpets and the robot drawn over the floor take the room around them: passes down
// and right, then up and left, carry each room's label into what's drawn over it.
const fillFloor = (labels: Int16Array, width: number, height: number) => {
  const take = (i: number, from: number) => {
    if (labels[i] === UNKNOWN && (labels[from] ?? UNKNOWN) >= 0) labels[i] = labels[from] as number;
  };

  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < width * height; i++) {
      if (i % width > 0) take(i, i - 1);

      if (i >= width) take(i, i - width);
    }

    for (let i = width * height - 1; i >= 0; i--) {
      if (i % width < width - 1) take(i, i + 1);

      if (i < width * (height - 1)) take(i, i + width);
    }
  }
};

// Each cell is what most of its pixels are; floor left unknown counts as wall.
const toCells = (labels: Int16Array, width: number, height: number, size: number) => {
  const columns = Math.ceil(width / size);
  const rows = Math.ceil(height / size);
  const cells = new Int16Array(columns * rows);
  const counts = new Map<number, number>();

  for (let cy = 0; cy < rows; cy++)
    for (let cx = 0; cx < columns; cx++) {
      counts.clear();

      for (let y = cy * size; y < Math.min(height, (cy + 1) * size); y++)
        for (let x = cx * size; x < Math.min(width, (cx + 1) * size); x++) {
          const label = labels[y * width + x] ?? OUTSIDE;
          const kind = label === UNKNOWN ? WALL : label;

          counts.set(kind, (counts.get(kind) ?? 0) + 1);
        }

      let best = OUTSIDE;
      let most = 0;

      for (const [kind, count] of counts)
        if (count > most) {
          best = kind;
          most = count;
        }

      cells[cy * columns + cx] = best;
    }

  return { cells, columns, rows };
};

const symbol = (cell: number) =>
  cell === OUTSIDE ? '.' : cell === WALL ? '#' : (LETTERS[cell] ?? '#');

/** Each row as runs of one symbol, `12.3#40a`: `.` outside, `#` wall, a letter the room by index. */
const encodeRows = (
  cells: Int16Array,
  columns: number,
  crop: { left: number; top: number; right: number; bottom: number },
) => {
  const rows: string[] = [];

  for (let y = crop.top; y <= crop.bottom; y++) {
    let row = '';
    let run = 0;
    let last = '';

    for (let x = crop.left; x <= crop.right; x++) {
      const next = symbol(cells[y * columns + x] ?? OUTSIDE);

      if (next === last) run++;
      else {
        if (run) row += `${run}${last}`;

        last = next;
        run = 1;
      }
    }

    rows.push(row + `${run}${last}`);
  }

  return rows;
};

const cropOf = (cells: Int16Array, columns: number, rows: number) => {
  let left = columns;
  let top = rows;
  let right = -1;
  let bottom = -1;

  for (let i = 0; i < cells.length; i++)
    if (cells[i] !== OUTSIDE) {
      left = Math.min(left, i % columns);
      right = Math.max(right, i % columns);
      top = Math.min(top, Math.floor(i / columns));
      bottom = Math.max(bottom, Math.floor(i / columns));
    }

  return right < 0 ? undefined : { left, top, right, bottom };
};

// A room's name goes at its cell nearest the middle of all of its cells.
const labelSpot = (cells: Int16Array, columns: number, index: number) => {
  const own: Point[] = [];

  for (let i = 0; i < cells.length; i++)
    if (cells[i] === index) own.push({ x: i % columns, y: Math.floor(i / columns) });

  if (!own.length) return undefined;

  const middle = {
    x: own.reduce((sum, p) => sum + p.x, 0) / own.length,
    y: own.reduce((sum, p) => sum + p.y, 0) / own.length,
  };

  return own.reduce((best, p) =>
    (p.x - middle.x) ** 2 + (p.y - middle.y) ** 2 <
    (best.x - middle.x) ** 2 + (best.y - middle.y) ** 2
      ? p
      : best,
  );
};

/**
 * A vacuum's map, drawn from its map image: every pixel as the room it's in, a wall, or outside,
 * in a grid of at most 220 cells across, cropped to the home. Its rooms carry the Home Assistant
 * area they're mapped to, when they are, so picking one picks that area to clean.
 */
export const vacuumMap = (
  image: Rgba,
  attributes: MapAttributes,
  /** Home Assistant's area for each room number. */
  areas: ReadonlyMap<number, string>,
  version: string,
): DrawnMap | undefined => {
  const rooms = placeRooms(attributes);
  const unproject = attributes.calibration_points && fromPixels(attributes.calibration_points);

  if (!rooms.length) return undefined;

  const { labels, robot } = classify(image, rooms);

  fillFloor(labels, image.width, image.height);

  const size = Math.max(1, Math.ceil(Math.max(image.width, image.height) / CELLS));
  const { cells, columns, rows } = toCells(labels, image.width, image.height, size);
  const crop = cropOf(cells, columns, rows);

  if (!crop || !unproject) return undefined;

  const at = (p: Point) => ({ x: p.x - crop.left, y: p.y - crop.top });

  const robotSpot = robot.length
    ? at({
        x: robot.reduce((sum, p) => sum + p.x, 0) / robot.length / size,
        y: robot.reduce((sum, p) => sum + p.y, 0) / robot.length / size,
      })
    : undefined;

  const map: FrameVacuumMap = {
    version,
    width: crop.right - crop.left + 1,
    height: crop.bottom - crop.top + 1,
    rows: encodeRows(cells, columns, crop),
    rooms: rooms.flatMap((room, index) => {
      const spot = labelSpot(cells, columns, index);
      const area = areas.get(room.number);

      return spot
        ? [
            {
              letter: LETTERS[index] ?? '',
              name: room.name,
              ...(area ? { area } : {}),
              ...at(spot),
            },
          ]
        : [];
    }),
    ...(robotSpot ? { robot: robotSpot } : {}),
  };

  return {
    map,
    toVacuum: (x, y) => unproject((x + crop.left) * size, (y + crop.top) * size),
  };
};
