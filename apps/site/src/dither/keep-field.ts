import { glowAt } from '@visor/brand/dither/glow';
import { gridAt } from '@visor/brand/dither/grid';
import { readColors } from '@visor/ui/dither/colors';

import { keepPainted } from './keep-painted';
import { blend, ease } from './shapes';

const EDGE = 64;
const TINT = 0.05;
const CLEAR = 16;
const BRIGHTER = 1.5;
const BESIDE = 0.57;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const wordsIn = (canvas: HTMLCanvasElement, around: DOMRect, dot: number): Box[] =>
  [...(canvas.closest('section, main')?.querySelectorAll('[data-words]') ?? [])].map((words) => {
    const box = words.getBoundingClientRect();

    return {
      left: (box.left - around.left) / dot,
      top: (box.top - around.top) / dot,
      right: (box.right - around.left) / dot,
      bottom: (box.bottom - around.top) / dot,
    };
  });

const clearOf = (boxes: Box[], x: number, y: number) =>
  boxes.reduce((least, { left, top, right, bottom }) => {
    const away = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));

    return Math.min(least, away / CLEAR);
  }, 1);

const paint = (canvas: HTMLCanvasElement, dot: number) => {
  const context = canvas.getContext('2d');

  if (!context) return;

  const { width, height } = canvas;
  const color = readColors(canvas);
  const [page, hot] = [color('--bg-solid'), color('--hot')];
  const around = canvas.getBoundingClientRect();
  const words = wordsIn(canvas, around, dot);
  const down = Math.round((around.top + window.scrollY) / dot);
  const span = Math.max(width * 0.6, height);
  const light = { x: width + span * BESIDE, y: down + height * 0.4, radius: 1, span };
  const image = context.createImageData(width, height);

  for (let y = 0; y < height; y++) {
    const inside = ease(Math.min(1, y / EDGE, (height - 1 - y) / EDGE));

    for (let x = 0; x < width; x++) {
      const lit = glowAt(x, y + down, light);
      const strength = lit ? Math.min(1, lit.strength * BRIGHTER) * clearOf(words, x, y) : 0;
      const share = Math.min(1, TINT * inside + strength);
      const at = (y * width + x) * 4;

      for (let channel = 0; channel < 3; channel++) {
        const from = page[channel] ?? 0;

        image.data[at + channel] = Math.floor(blend(from, hot[channel] ?? 0, share) + gridAt(x, y));
      }

      image.data[at + 3] = 255;
    }
  }

  context.putImageData(image, 0, 0);
};

export const keepField = (canvas: HTMLCanvasElement) =>
  keepPainted(canvas, (dot) => paint(canvas, dot));
