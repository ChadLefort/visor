import type { FrameHomeCall } from '@visor/shared/frame';
import type { FrameVacuumMap } from '@visor/shared/frame-vacuum';
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';

import { Robot } from './Robot';
import type { VacuumPhase } from './vacuum';

type Shapes = {
  walls: string;
  rooms: Map<string, string>;
  seams: string;
  /** Each room's width in cells, which its name wraps within. */
  widths: Map<string, number>;
};

/**
 * The map's shapes in its cells: walls and each room as runs of whole cells, and a seam wherever
 * two rooms meet with no wall between them, so an open kitchen and living room still read as two.
 */
const mapShapes = (map: FrameVacuumMap): Shapes => {
  const cells: string[] = [];
  const rooms = new Map<string, string>();
  let walls = '';

  map.rows.forEach((row, y) => {
    let x = 0;

    for (const [, count, symbol = '.'] of row.matchAll(/(\d+)(\D)/g)) {
      const run = Number(count);
      const rect = `M${x} ${y}h${run}v1h-${run}z`;

      if (symbol === '#') walls += rect;
      else if (symbol !== '.') rooms.set(symbol, (rooms.get(symbol) ?? '') + rect);

      for (let i = 0; i < run; i++) cells[y * map.width + x + i] = symbol;

      x += run;
    }
  });

  const room = (x: number, y: number) => {
    const symbol = cells[y * map.width + x];

    return symbol && symbol !== '.' && symbol !== '#' ? symbol : undefined;
  };

  let seams = '';

  for (let y = 0; y < map.height; y++)
    for (let x = 0; x < map.width; x++) {
      const here = room(x, y);

      if (!here) continue;

      const right = room(x + 1, y);
      const below = room(x, y + 1);

      if (right && right !== here) seams += `M${x + 1} ${y}v1`;

      if (below && below !== here) seams += `M${x} ${y + 1}h1`;
    }

  const widths = new Map<string, number>();
  const spans = new Map<string, [number, number]>();

  cells.forEach((symbol, i) => {
    if (!symbol || symbol === '.' || symbol === '#') return;

    const x = i % map.width;
    const [left, right] = spans.get(symbol) ?? [x, x];

    spans.set(symbol, [Math.min(left, x), Math.max(right, x)]);
  });

  for (const [symbol, [left, right]] of spans) widths.set(symbol, right - left + 1);

  return { walls, rooms, seams, widths };
};

// The map as large as its place allows, whole, at its own shape.
const useFit = (ratio: number) => {
  const place = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number }>();

  useEffect(() => {
    const element = place.current;

    if (!element) return;

    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;

      const { width, height } = entry.contentRect;

      setSize(
        width / height > ratio
          ? { width: height * ratio, height }
          : { width, height: width / ratio },
      );
    });

    observer.observe(element);

    return () => observer.disconnect();
  }, [ratio]);

  return { place, size };
};

/** A rectangle on the map, in its cells: two opposite corners, x, y, x, y. */
export type Zone = NonNullable<NonNullable<FrameHomeCall['data']>['zone']>;

const percent = (value: number, of: number) => `${((value + 0.5) / of) * 100}%`;

// A drawn area smaller than this many cells across or down is a slip, not an area.
const SMALLEST_ZONE = 4;

const round = (value: number) => Math.round(value * 10) / 10;

/** Drawing an area: a drag across the map marks a rectangle, kept in the map's cells. */
const useZoneDrag = (map: FrameVacuumMap, onZone: (zone: Zone | undefined) => void) => {
  const start = useRef<[number, number]>(undefined);

  const cellAt = (event: PointerEvent<HTMLDivElement>): [number, number] => {
    const box = event.currentTarget.getBoundingClientRect();
    const clamp = (value: number, most: number) => round(Math.min(most, Math.max(0, value)));

    return [
      clamp(((event.clientX - box.left) / box.width) * map.width, map.width),
      clamp(((event.clientY - box.top) / box.height) * map.height, map.height),
    ];
  };

  const toZone = (from: [number, number], to: [number, number]): Zone => [...from, ...to];

  return {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      start.current = cellAt(event);
      onZone(undefined);
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      if (start.current) onZone(toZone(start.current, cellAt(event)));
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
      const from = start.current;

      start.current = undefined;

      if (!from) return;

      const [x, y] = cellAt(event);
      const big = Math.abs(x - from[0]) >= SMALLEST_ZONE && Math.abs(y - from[1]) >= SMALLEST_ZONE;

      onZone(big ? toZone(from, [x, y]) : undefined);
    },
  };
};

const ZoneRect = ({ zone }: { zone: Zone }) => {
  const [x1, y1, x2, y2] = zone;

  return (
    <rect
      className="map-zone"
      x={Math.min(x1, x2)}
      y={Math.min(y1, y2)}
      width={Math.abs(x2 - x1)}
      height={Math.abs(y2 - y1)}
    />
  );
};

/** Drawing an area on the map: what's drawn, and what a new drawing replaces it with. */
export type ZoneDrawing = { zone: Zone | undefined; onZone: (zone: Zone | undefined) => void };

type DrawingProps = {
  map: FrameVacuumMap;
  size: { width: number; height: number };
  phase: VacuumPhase;
  picked: readonly string[];
  onPick: (picked: readonly string[]) => void;
  drawing?: ZoneDrawing;
};

const DrawLayer = ({ map, onZone }: { map: FrameVacuumMap; onZone: ZoneDrawing['onZone'] }) => (
  <div
    className="vacuum-map-draw"
    role="application"
    aria-label="Drag across the map to mark an area to clean"
    {...useZoneDrag(map, onZone)}
  />
);

// The map at its fitted size: the rooms, walls and seams, each room's name, and the robot. While
// an area is being drawn, a layer over it takes the drag and the room names only show.
const MapDrawing = ({ map, size, phase, picked, onPick, drawing }: DrawingProps) => {
  const shapes = mapShapes(map);

  const pickedLetters = new Set(
    map.rooms.filter((room) => room.area && picked.includes(room.area)).map((room) => room.letter),
  );

  return (
    <div className="vacuum-map" style={{ width: size.width, height: size.height }}>
      <svg viewBox={`0 0 ${map.width} ${map.height}`} width="100%" height="100%" aria-hidden="true">
        {[...shapes.rooms].map(([letter, d]) => (
          <path
            key={letter}
            d={d}
            className={pickedLetters.has(letter) ? 'map-room is-picked' : 'map-room'}
          />
        ))}
        <path d={shapes.walls} className="map-wall" />
        <path d={shapes.seams} className="map-seam" />
        {drawing?.zone ? <ZoneRect zone={drawing.zone} /> : null}
      </svg>
      {map.rooms.map((room) => {
        const on = pickedLetters.has(room.letter);

        return (
          <button
            key={room.letter}
            type="button"
            className={on ? 'map-room-name is-on' : 'map-room-name'}
            style={{
              left: percent(room.x, map.width),
              top: percent(room.y, map.height),
              maxWidth: ((shapes.widths.get(room.letter) ?? map.width) / map.width) * size.width,
            }}
            disabled={!room.area || Boolean(drawing)}
            aria-pressed={on}
            onClick={() => {
              if (room.area)
                onPick(on ? picked.filter((area) => area !== room.area) : [...picked, room.area]);
            }}
          >
            {room.name}
          </button>
        );
      })}
      {map.robot ? (
        <span
          className="vacuum-map-robot"
          style={{ left: percent(map.robot.x, map.width), top: percent(map.robot.y, map.height) }}
        >
          <Robot phase={phase} size={40} mini />
        </span>
      ) : null}
      {drawing ? <DrawLayer map={map} onZone={drawing.onZone} /> : null}
    </div>
  );
};

/**
 * The vacuum's map in the frame's own colors: its rooms as panels, its walls and furniture as the
 * lines between them, each room's name a button that picks it (when Home Assistant maps it to an
 * area), and the robot where it is, at work while it cleans. With `drawing`, a drag marks an area.
 */
export const VacuumMap = ({
  map,
  phase,
  picked,
  onPick,
  drawing,
  fallback,
}: {
  map: FrameVacuumMap | undefined;
  phase: VacuumPhase;
  picked: readonly string[];
  onPick: (picked: readonly string[]) => void;
  drawing?: ZoneDrawing;
  /** What shows until the map comes, or when Home Assistant draws none. */
  fallback: ReactNode;
}) => {
  const { place, size } = useFit(map ? map.width / map.height : 1);

  if (!map) return <>{fallback}</>;

  return (
    <div className="vacuum-map-place" ref={place}>
      {size ? (
        <MapDrawing
          map={map}
          size={size}
          phase={phase}
          picked={picked}
          onPick={onPick}
          {...(drawing ? { drawing } : {})}
        />
      ) : null}
    </div>
  );
};
