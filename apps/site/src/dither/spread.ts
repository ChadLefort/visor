import { speckle } from './dither';

const SIZE = 48;
const REACH = 7;

const cell = (x: number, y: number) => ((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE);

const build = () => {
  const crowded = Float32Array.from({ length: SIZE * SIZE }, (_, at) => speckle(at, 1) / 1000);
  const order = new Float32Array(SIZE * SIZE).fill(-1);

  for (let step = 0; step < order.length; step++) {
    let emptiest = -1;

    for (let at = 0; at < order.length; at++) {
      const less = (crowded[at] ?? 0) < (crowded[emptiest] ?? Infinity);

      if ((order[at] ?? 0) < 0 && less) emptiest = at;
    }

    const x = emptiest % SIZE;
    const y = Math.floor(emptiest / SIZE);

    order[emptiest] = (step + 0.5) / order.length;

    for (let dy = -REACH; dy <= REACH; dy++) {
      for (let dx = -REACH; dx <= REACH; dx++) {
        const at = cell(x + dx, y + dy);

        crowded[at] = (crowded[at] ?? 0) + Math.exp(-(dx * dx + dy * dy) / 7.2);
      }
    }
  }

  return order;
};

let grid: Float32Array | undefined;

export const spreadAt = (x: number, y: number) => {
  grid ??= build();

  return grid[cell(x % SIZE, y % SIZE)] ?? 1;
};
