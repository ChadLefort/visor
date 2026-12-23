import './dither.css';

import { gridAt } from '@visor/brand/dither/grid';
import { spreadAt } from '@visor/brand/dither/spread';
import { useEffect, useRef } from 'react';

import { readColors } from './colors';
import { shadeAt } from './fields';
import type { FieldName } from './fields';
import { keepPainted } from './keep-painted';
import { blend, ease } from './shapes';

const EDGE = 64;
const TINT = 0.05;
const CLEAR = 16;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const wordsIn = (canvas: HTMLCanvasElement, dot: number): Box[] => {
  const around = canvas.getBoundingClientRect();

  return [...(canvas.parentElement?.querySelectorAll('[data-words]') ?? [])].map((words) => {
    const box = words.getBoundingClientRect();

    return {
      left: (box.left - around.left) / dot,
      top: (box.top - around.top) / dot,
      right: (box.right - around.left) / dot,
      bottom: (box.bottom - around.top) / dot,
    };
  });
};

const clearOf = (boxes: Box[], x: number, y: number) =>
  boxes.reduce((least, { left, top, right, bottom }) => {
    const away = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));

    return Math.min(least, away / CLEAR);
  }, 1);

const paint = (canvas: HTMLCanvasElement, field: FieldName, words: Box[]) => {
  const context = canvas.getContext('2d');

  if (!context) return;

  const { width, height } = canvas;
  const color = readColors(canvas);
  const [page, hot] = [color('--bg-solid'), color('--hot')];
  const image = context.createImageData(width, height);

  for (let y = 0; y < height; y++) {
    const inside = ease(Math.min(1, y / EDGE, (height - 1 - y) / EDGE));

    for (let x = 0; x < width; x++) {
      const { light, strength } = shadeAt(field, x / width, y / height);
      const spread = spreadAt(x, y);
      const clear = light > spread ? inside * clearOf(words, x, y) : 0;
      const share = TINT * inside + (light * clear > spread ? strength * clear : 0);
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

export const Backdrop = ({ field }: { field: FieldName }) => {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;

    if (!canvas) return;

    return keepPainted(canvas, (dot) => paint(canvas, field, wordsIn(canvas, dot)));
  }, [field]);

  return <canvas ref={ref} className="glow" aria-hidden="true" />;
};
