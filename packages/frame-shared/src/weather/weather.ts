import type { FrameIconElement } from '../icons/icons';
import { cardBox } from '../layout/cards';
import type { CardSize, nowLook } from '../layout/cards';
import { frameCondition } from './conditions';

export const FRAME_BACKDROPS = [
  'clear-day',
  'clear-night',
  'partly-cloudy',
  'partly-cloudy-night',
  'cloudy',
  'rain',
  'storm',
  'snow',
  'fog',
] as const;

export type FrameBackdrop = (typeof FRAME_BACKDROPS)[number];

export const FRAME_BACKDROP_SIZE = { width: 296, height: 200, artLeft: 86 } as const;

// Clear of the temperature and condition (about half an em per letter at 22 px); the foot sits under the shapes.
export const skyArtWidth = (
  size: CardSize,
  look: ReturnType<typeof nowLook>,
  condition: string,
) => {
  const { width } = cardBox(size);

  const text = look.pad + Math.max(1.65 * look.temperature, 11 * condition.length) + 16;

  return Math.max(
    0,
    Math.min(
      (look.sky * FRAME_BACKDROP_SIZE.width) / FRAME_BACKDROP_SIZE.height,
      (width - text) / (1 - FRAME_BACKDROP_SIZE.artLeft / FRAME_BACKDROP_SIZE.width),
    ),
  );
};

export type FrameBackdropArt = { sky: string; shapes: readonly FrameIconElement[] };

const CLOUD = 'M150 96 a28 28 0 0 1 26 -36 a38 38 0 0 1 72 8 a24 24 0 0 1 10 28 Z';
const RAIN_CLOUD = 'M156 92 a28 28 0 0 1 26 -36 a38 38 0 0 1 72 8 a24 24 0 0 1 10 28 Z';
const DROP = { stroke: '#569cd6', 'stroke-width': '3', 'stroke-linecap': 'round' };

const drops = (points: [number, number][]): FrameIconElement[] =>
  points.map(([x, y]) => ['path', { d: `M${x} ${y} l-8 22`, ...DROP }]);

const dots = (fill: string, points: [number, number, number][]): FrameIconElement[] =>
  points.map(([cx, cy, r]) => ['circle', { cx: `${cx}`, cy: `${cy}`, r: `${r}`, fill }]);

export const FRAME_BACKDROP_ART: Readonly<Record<FrameBackdrop, FrameBackdropArt>> = {
  'clear-day': {
    sky: '#2f5680',
    shapes: [
      ['circle', { cx: '222', cy: '70', r: '58', fill: 'rgba(229, 192, 123, 0.16)' }],
      ['circle', { cx: '222', cy: '70', r: '38', fill: '#e5c07b' }],
      ['path', { d: 'M0 172 L80 150 L170 166 L296 140 L296 200 L0 200 Z', fill: '#284868' }],
    ],
  },
  'clear-night': {
    sky: '#1a2238',
    shapes: [
      ['circle', { cx: '224', cy: '66', r: '30', fill: '#d7dae0' }],
      ['circle', { cx: '238', cy: '56', r: '26', fill: '#1a2238' }],
      ...dots('#d7dae0', [
        [120, 30, 1.6],
        [160, 54, 1.2],
        [268, 120, 1.4],
        [188, 22, 1.2],
        [150, 100, 1],
      ]),
      ['path', { d: 'M0 176 L110 158 L200 170 L296 152 L296 200 L0 200 Z', fill: '#141a2b' }],
    ],
  },
  'partly-cloudy': {
    sky: '#33507a',
    shapes: [
      ['circle', { cx: '214', cy: '62', r: '34', fill: '#e5c07b' }],
      [
        'path',
        {
          d: 'M166 118 a26 26 0 0 1 24 -34 a34 34 0 0 1 64 8 a22 22 0 0 1 8 26 Z',
          fill: '#c9ced6',
        },
      ],
      [
        'path',
        {
          d: 'M98 76 a14 14 0 0 1 14 -18 a20 20 0 0 1 36 6 a12 12 0 0 1 4 12 Z',
          fill: 'rgba(201, 206, 214, 0.55)',
        },
      ],
    ],
  },
  'partly-cloudy-night': {
    sky: '#1a2238',
    shapes: [
      ['circle', { cx: '214', cy: '62', r: '30', fill: '#d7dae0' }],
      ['circle', { cx: '228', cy: '52', r: '26', fill: '#1a2238' }],
      [
        'path',
        {
          d: 'M166 118 a26 26 0 0 1 24 -34 a34 34 0 0 1 64 8 a22 22 0 0 1 8 26 Z',
          fill: '#c9ced6',
        },
      ],
      [
        'path',
        {
          d: 'M98 76 a14 14 0 0 1 14 -18 a20 20 0 0 1 36 6 a12 12 0 0 1 4 12 Z',
          fill: 'rgba(201, 206, 214, 0.55)',
        },
      ],
    ],
  },
  cloudy: {
    sky: '#3a4252',
    shapes: [
      ['path', { d: CLOUD, fill: '#6f7888' }],
      [
        'path',
        {
          d: 'M184 136 a26 26 0 0 1 24 -32 a34 34 0 0 1 64 6 a22 22 0 0 1 10 26 Z',
          fill: '#8a93a2',
        },
      ],
      [
        'path',
        { d: 'M86 60 a14 14 0 0 1 14 -18 a20 20 0 0 1 36 6 a12 12 0 0 1 4 12 Z', fill: '#5a6372' },
      ],
    ],
  },
  rain: {
    sky: '#2a3443',
    shapes: [
      ['path', { d: RAIN_CLOUD, fill: '#5a6476' }],
      ...drops([
        [176, 108],
        [200, 108],
        [224, 108],
        [248, 108],
        [188, 140],
        [212, 140],
        [236, 140],
      ]),
    ],
  },
  storm: {
    sky: '#232836',
    shapes: [
      ['path', { d: CLOUD, fill: '#454c5c' }],
      ['path', { d: 'M212 100 l-16 34 h18 l-12 34 l34 -46 h-18 l12 -22 Z', fill: '#e5c07b' }],
      ...drops([
        [176, 108],
        [256, 108],
        [184, 140],
      ]),
    ],
  },
  snow: {
    sky: '#3a4658',
    shapes: [
      ['path', { d: RAIN_CLOUD, fill: '#7d8798' }],
      ...dots('#eceef2', [
        [176, 118, 3.5],
        [204, 128, 3],
        [232, 116, 3.5],
        [256, 134, 3],
        [188, 150, 3],
        [218, 160, 3.5],
        [246, 166, 3],
        [120, 146, 2.5],
      ]),
      ['path', { d: 'M0 182 L296 172 L296 200 L0 200 Z', fill: '#d7dce3' }],
    ],
  },
  fog: {
    sky: '#3b4049',
    shapes: [
      ...[
        [96, 54, 180],
        [132, 80, 150],
        [110, 106, 176],
        [150, 132, 130],
      ].map(([x, y, width]): FrameIconElement => [
        'rect',
        {
          x: `${x}`,
          y: `${y}`,
          width: `${width}`,
          height: '14',
          rx: '7',
          fill: 'rgba(236, 238, 242, 0.14)',
        },
      ]),
      ['path', { d: 'M0 178 L296 170 L296 200 L0 200 Z', fill: '#343840' }],
    ],
  },
};

export const FRAME_NIGHT_BACKDROPS: Readonly<Partial<Record<FrameBackdrop, FrameBackdrop>>> = {
  'clear-day': 'clear-night',
  'partly-cloudy': 'partly-cloudy-night',
};

export const backdropFor = (condition: string, night: boolean): FrameBackdropArt => {
  const { backdrop } = frameCondition(condition);

  return FRAME_BACKDROP_ART[(night && FRAME_NIGHT_BACKDROPS[backdrop]) || backdrop];
};

// The ground runs the whole width of the sky, so it's drawn apart from the shapes: a path from 0.
const isGround = ([tag, attributes]: FrameIconElement) =>
  tag === 'path' && (attributes.d ?? '').startsWith('M0 ');

export const backdropParts = (art: FrameBackdropArt) => ({
  shapes: art.shapes.filter((shape) => !isGround(shape)),
  ground: art.shapes.filter(isGround),
});
