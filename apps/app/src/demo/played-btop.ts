import { mixHex, readablePalette } from '@visor/shared/appearance/themes';
import type { Theme } from '@visor/shared/appearance/themes';

type Cell = { text: string; color: string; bold: boolean; on?: string };

type Gradient = readonly [low: string, middle: string, high: string];

type Colors = ReturnType<typeof colorsOf>;

/** What btop's own theme file would say, from Visor's theme. It has no background, as with theme_background off. */
const colorsOf = (theme: Theme) => {
  const palette = readablePalette(theme);
  const { text, muted, dim, accent, green, yellow, orange, red, blue, cyan, purple } = palette;

  return {
    text,
    muted,
    dim,
    accent,
    line: mixHex(palette.panel, dim, 0.55),
    empty: mixHex(palette.panel, dim, 0.35),
    selected: mixHex(palette.panel, red, 0.28),
    boxes: { cpu: blue, mem: green, net: purple, proc: cyan },
    load: [green, yellow, red],
    heat: [blue, orange, red],
    used: [green, yellow, red],
    free: [mixHex(palette.panel, green, 0.6), green, green],
    cached: [mixHex(palette.panel, cyan, 0.6), cyan, cyan],
    available: [mixHex(palette.panel, yellow, 0.6), yellow, yellow],
    download: [mixHex(palette.panel, blue, 0.6), blue, blue],
    upload: [mixHex(palette.panel, purple, 0.6), purple, purple],
  } as const;
};

const shade = ([low, middle, high]: Gradient, percent: number) =>
  percent < 50 ? mixHex(low, middle, percent / 50) : mixHex(middle, high, (percent - 50) / 50);

const UP = ' ⢀⢠⢰⢸⡀⣀⣠⣰⣸⡄⣄⣤⣴⣼⡆⣆⣦⣶⣾⡇⣇⣧⣷⣿';
const DOWN = ' ⠈⠘⠸⢸⠁⠉⠙⠹⢹⠃⠋⠛⠻⢻⠇⠏⠟⠿⢿⡇⡏⡟⡿⣿';

const screenOf = (columns: number, rows: number) => {
  const cells: (Cell | undefined)[][] = Array.from({ length: rows }, () => []);

  const put = (
    x: number,
    y: number,
    text: string,
    color: string,
    { bold = false, on = '' } = {},
  ) => {
    for (const [index, letter] of Array.from(text).entries()) {
      const row = cells[y];

      if (row && x + index >= 0 && x + index < columns) {
        row[x + index] = { text: letter, color, bold, ...(on ? { on } : {}) };
      }
    }
  };

  return { columns, rows, cells, put };
};

type Screen = ReturnType<typeof screenOf>;

const channels = (hex: string) =>
  [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)).join(';');

/** The whole screen again. A terminal shows it at once, between the two marks around it. */
const printed = ({ cells, columns }: Screen) => {
  const lines = cells.map((row, y) => {
    let line = `\u001b[${y + 1};1H\u001b[0m`;
    let style = '';

    for (let x = 0; x < columns; x += 1) {
      const cell = row[x];

      const next = cell
        ? `\u001b[0;${cell.bold ? '1;' : ''}38;2;${channels(cell.color)}${cell.on ? `;48;2;${channels(cell.on)}` : ''}m`
        : '\u001b[0m';

      if (next !== style) line += next;

      style = next;
      line += cell?.text ?? ' ';
    }

    return line;
  });

  return `\u001b[?2026h\u001b[?25l${lines.join('')}\u001b[0m\u001b[?2026l`;
};

type Box = { x: number; y: number; w: number; h: number };

/** Words set into a box's border, with the key that reaches them in the accent. */
const tab = (
  screen: Screen,
  x: number,
  y: number,
  words: string,
  key: number,
  line: string,
  colors: Colors,
  below = false,
) => {
  const [open, close] = below ? ['┘', '└'] : ['┐', '┌'];

  screen.put(x, y, `${open}${words}${close}`, line);
  screen.put(x + 1, y, words, colors.text, { bold: true });

  if (key >= 0) {
    screen.put(x + 1 + key, y, Array.from(words)[key] ?? '', colors.accent, { bold: true });
  }

  return x + Array.from(words).length + 2;
};

const box = (screen: Screen, { x, y, w, h }: Box, line: string) => {
  screen.put(x, y, `╭${'─'.repeat(w - 2)}╮`, line);
  screen.put(x, y + h - 1, `╰${'─'.repeat(w - 2)}╯`, line);

  for (let row = 1; row < h - 1; row += 1) {
    screen.put(x, y + row, '│', line);
    screen.put(x + w - 1, y + row, '│', line);
  }
};

/** Two samples a cell and four steps a cell high, newest on the right. */
const graph = (
  screen: Screen,
  { x, y, w, h }: Box,
  samples: readonly number[],
  gradient: Gradient,
  down = false,
) => {
  const shown = samples.slice(-w * 2);
  const missing = w * 2 - shown.length;
  const at = (index: number) => shown[index - missing] ?? 0;

  for (let row = 0; row < h; row += 1) {
    const floor = ((down ? row : h - 1 - row) * 100) / h;
    const color = shade(gradient, h === 1 ? 0 : floor + 100 / h / 2);

    const steps = (value: number) =>
      Math.max(floor === 0 ? 1 : 0, Math.min(4, Math.round(((value - floor) * h * 4) / 100)));

    for (let column = 0; column < w; column += 1) {
      const [left, right] = [at(column * 2), at(column * 2 + 1)];
      const sign = (down ? DOWN : UP)[steps(left) * 5 + steps(right)] ?? ' ';

      if (sign !== ' ') {
        // A selected row stays lit behind its graph.
        const on = screen.cells[y + row]?.[x + column]?.on;

        screen.put(
          x + column,
          y + row,
          sign,
          h === 1 ? shade(gradient, Math.max(left, right)) : color,
          { on },
        );
      }
    }
  }
};

const meter = (
  screen: Screen,
  x: number,
  y: number,
  w: number,
  percent: number,
  gradient: Gradient,
  empty: string,
) => {
  for (let index = 0; index < w; index += 1) {
    const share = ((index + 1) * 100) / w;
    const lit = share <= percent + 50 / w;

    screen.put(x + index, y, '■', lit ? shade(gradient, share) : empty);
  }
};

const CORES = 10;
const HISTORY = 400;
const TICK_MS = 200;
const OVEN = 'cake-oven';

/** A number between -1 and 1 that is the same in every run. */
const wobble = (tick: number, seed: number) =>
  (Math.sin(tick * 0.9 + seed * 12.9) +
    Math.sin(tick * 0.37 + seed * 78.2) +
    Math.sin(tick * 1.7 + seed * 3.3)) /
  3;

const PROCESSES = [
  { pid: 612, name: 'postgres', mem: '184M', cpu: 2.9 },
  { pid: 48_213, name: 'bun', mem: '142M', cpu: 2.5 },
  { pid: 48_297, name: 'vite', mem: '208M', cpu: 2.3 },
  { pid: 977, name: 'turrets', mem: '61M', cpu: 2.4 },
  { pid: 1204, name: 'portals', mem: '96M', cpu: 0.6 },
  { pid: 655, name: 'redis', mem: '23M', cpu: 0.5 },
  { pid: 52_340, name: 'btop', mem: '12M', cpu: 0.5 },
  { pid: 1311, name: 'rex', mem: '44M', cpu: 0.4 },
  { pid: 803, name: 'nginx', mem: '9.1M', cpu: 0.3 },
  { pid: 1288, name: 'lifts', mem: '37M', cpu: 0.3 },
  { pid: 1290, name: 'bridge', mem: '31M', cpu: 0.2 },
  { pid: 1342, name: 'cubes', mem: '28M', cpu: 0.2 },
  { pid: 902, name: 'toxins', mem: '18M', cpu: 0.1 },
  { pid: 1377, name: 'subjects', mem: '52M', cpu: 0.1 },
  { pid: 1401, name: 'radio', mem: '14M', cpu: 0.1 },
  { pid: 48_120, name: 'zsh', mem: '5.2M', cpu: 0 },
  { pid: 48_161, name: 'zsh', mem: '5.0M', cpu: 0 },
  { pid: 1420, name: 'cameras', mem: '73M', cpu: 0 },
  { pid: 1433, name: 'doors', mem: '8.4M', cpu: 0 },
  { pid: 1450, name: 'sync', mem: '26M', cpu: 0 },
  { pid: 1466, name: 'backup', mem: '11M', cpu: 0 },
  { pid: 391, name: 'sshd', mem: '4.8M', cpu: 0 },
  { pid: 402, name: 'cron', mem: '3.1M', cpu: 0 },
  { pid: 1, name: 'launchd', mem: '16M', cpu: 0 },
];

// When the oven got stuck, some seconds before somebody looks, and how the machine's load went up.
const STUCK = HISTORY - 46;
const RISING = [31, 58, 82, 93];

// The load once the oven is let go, a sample at a time.
const FALLING = [71, 43, 24, 16];
const OVEN_FALLING = [58, 21, 6];

const DISKS = [
  { name: 'root', size: '460G', used: 31, left: '143G' },
  { name: 'chambers', size: '1.8T', used: 64, left: '1.2T' },
  { name: 'backup', size: '3.6T', used: 47, left: '1.7T' },
];

const MEMORY = [
  { name: 'Used', value: '9.62 GiB', percent: 60, color: 'used' },
  { name: 'Avail', value: '6.38 GiB', percent: 40, color: 'available' },
  { name: 'Cached', value: '4.11 GiB', percent: 26, color: 'cached' },
  { name: 'Free', value: '2.27 GiB', percent: 14, color: 'free' },
] as const;

type Sample = {
  tick: number;
  /** Ticks since the oven was restarted, or nothing while it is stuck. */
  since: number | undefined;
};

const quiet = (tick: number) => 17 + wobble(tick, 1) * 9;

const loadAt = ({ tick, since }: Sample) => {
  if (since !== undefined) return FALLING[since] ?? 15 + wobble(tick, 1) * 4;

  return tick < STUCK ? quiet(tick) : (RISING[tick - STUCK] ?? 98 + wobble(tick, 1) * 2);
};

const OVEN_AT_REST = 1.9;
const OVEN_STUCK = 86;

const ovenAt = ({ tick, since }: Sample) => {
  if (since !== undefined) return OVEN_FALLING[since] ?? OVEN_AT_REST;

  if (tick < STUCK) return OVEN_AT_REST;

  return ((RISING[tick - STUCK] ?? 100) / 100) * OVEN_STUCK + wobble(tick, 2) * 0.6;
};

const coreAt = (sample: Sample, core: number) =>
  Math.max(
    0,
    Math.min(100, loadAt(sample) + wobble(sample.tick, core + 5) * (loadAt(sample) > 90 ? 2 : 7)),
  );

const heatAt = ({ tick, since }: Sample, core: number) =>
  Math.round(
    (since === undefined
      ? Math.min(91, 58 + Math.max(0, tick - STUCK) * 3)
      : Math.max(58, 91 - since * 3)) +
      (core % 4) -
      1,
  );

const percent = (value: number) => `${Math.round(value)}%`;

const drawCores = (screen: Screen, area: Box, samples: readonly Sample[], colors: Colors) => {
  const { x, y, w, h } = area;
  const now = samples.at(-1) ?? { tick: 0, since: undefined };

  box(screen, area, colors.line);
  tab(screen, x + 2, y, 'M4', -1, colors.line, colors);

  const load = loadAt(now);
  const heats = samples.map((sample) => heatAt(sample, 1));

  screen.put(x + 1, y + 1, 'CPU', colors.text, { bold: true });
  meter(screen, x + 5, y + 1, w - 23, load, colors.load, colors.empty);
  screen.put(x + w - 17, y + 1, percent(load).padStart(4), shade(colors.load, load));
  graph(screen, { x: x + w - 12, y: y + 1, w: 5, h: 1 }, heats, colors.heat);
  screen.put(
    x + w - 6,
    y + 1,
    `${heatAt(now, 1)}°C`.padStart(5),
    shade(colors.heat, heatAt(now, 1)),
  );

  const half = Math.floor((w - 1) / 2);

  for (let core = 0; core < CORES; core += 1) {
    const left = x + 1 + (core < CORES / 2 ? 0 : half);
    const row = y + 2 + (core % (CORES / 2));
    const value = coreAt(now, core);

    screen.put(left, row, `C${core}`, colors.text, { bold: true });
    graph(
      screen,
      { x: left + 3, y: row, w: half - 14, h: 1 },
      samples.map((sample) => coreAt(sample, core)),
      colors.load,
    );
    screen.put(left + half - 11, row, percent(value).padStart(4), shade(colors.load, value));
    screen.put(
      left + half - 6,
      row,
      `${heatAt(now, core)}°C`,
      shade(colors.heat, heatAt(now, core)),
    );

    if (core >= CORES / 2) screen.put(left - 1, row, '│', colors.line);
  }

  const average = now.since === undefined ? '14.20 9.35 4.12' : '13.68 9.31 4.13';

  screen.put(x + w - 26, y + h - 2, 'Load avg:', colors.text);
  screen.put(x + w - 16, y + h - 2, average, colors.muted);
};

const drawCpu = (screen: Screen, area: Box, samples: readonly Sample[], colors: Colors) => {
  const line = colors.boxes.cpu;
  const { x, y, w, h } = area;
  const loads = samples.map(loadAt);

  box(screen, area, line);
  tab(
    screen,
    tab(screen, tab(screen, x + 2, y, '¹cpu', 0, line, colors) + 2, y, 'menu', 0, line, colors),
    y,
    'preset *',
    0,
    line,
    colors,
  );
  tab(
    screen,
    x + Math.floor(w / 2) - 4,
    y,
    new Date().toLocaleTimeString('en-GB'),
    -1,
    line,
    colors,
  );

  const pace = tab(screen, x + w - 13, y, `- ${TICK_MS}ms +`, 0, line, colors);

  screen.put(pace - 2, y, '+', colors.accent, { bold: true });

  const inner = { w: Math.min(44, Math.floor(w / 2)), h: CORES / 2 + 4, x: 0, y: 0 };

  inner.x = x + w - inner.w - 1;
  inner.y = y + 1 + Math.max(0, Math.floor((h - 2 - inner.h) / 2));

  const graphs = { x: x + 1, w: w - inner.w - 2 };
  const top = Math.ceil((h - 2) / 2);

  graph(screen, { ...graphs, y: y + 1, h: top }, loads, colors.load);
  graph(screen, { ...graphs, y: y + 1 + top, h: h - 2 - top }, loads, colors.load, true);
  screen.put(x + 2, y + h - 2, 'up 12d 04:17', colors.muted);

  drawCores(screen, inner, samples, colors);
};

const divide = (screen: Screen, { x, y, w }: Omit<Box, 'h'>, colors: Colors, line: string) => {
  screen.put(x, y, `├${'─'.repeat(w - 2)}┤`, colors.line);
  screen.put(x, y, '├', line);
};

const drawDisks = (screen: Screen, { x, y, w, h }: Box, tick: number, colors: Colors) => {
  for (const [index, { name, size, used, left: rest }] of DISKS.entries()) {
    const row = y + 1 + index * 4;
    const start = x + 1;
    const width = w - 2;

    if (row + 2 >= y + h - 1) break;

    divide(screen, { x, y: row, w: width + 2 }, colors, colors.line);
    screen.put(x + w - 1, row, '│', colors.boxes.mem);
    screen.put(start, row, name, colors.text, { bold: true });
    screen.put(start + width - size.length - 1, row, size, colors.text);
    screen.put(start, row + 1, ' IO', colors.text);
    graph(
      screen,
      { x: start + 4, y: row + 1, w: width - 5, h: 1 },
      Array.from({ length: width * 2 }, (_, at) =>
        Math.max(0, wobble(tick + at, index + 50) * 60 - 20),
      ),
      colors.free,
    );
    screen.put(start, row + 2, 'U', colors.text);
    meter(screen, start + 2, row + 2, width - 8, used, colors.used, colors.empty);
    screen.put(start + width - 5, row + 2, rest.padStart(5), colors.text);
  }
};

const drawMemory = (screen: Screen, area: Box, { tick }: Sample, colors: Colors) => {
  const line = colors.boxes.mem;
  const { x, y, w, h } = area;
  const left = Math.floor(w / 2);

  box(screen, area, line);
  tab(screen, x + 2, y, '²mem', 0, line, colors);
  tab(screen, x + left + 1, y, 'disks', 0, line, colors);
  tab(screen, x + w - 6, y, 'io', 0, line, colors);
  screen.put(x + 2, y + 1, 'Total:', colors.text, { bold: true });
  screen.put(x + left - 9, y + 1, '16.0 GiB', colors.text);

  const step = Math.max(2, Math.floor((h - 3) / MEMORY.length));

  for (const [index, { name, value, percent: share, color }] of MEMORY.entries()) {
    const row = y + 2 + index * step;
    const now = share + wobble(tick, index + 30) * 0.8;

    divide(screen, { x, y: row, w: left + 1 }, colors, line);
    screen.put(x + 1, row, `${name}:`, colors.text, { bold: true });
    screen.put(x + left - 9, row, value, colors.text);
    screen.put(x + 2, row + 1, percent(now).padStart(3), colors.text);

    if (step > 2) {
      graph(
        screen,
        { x: x + 6, y: row + 1, w: left - 6, h: step - 1 },
        Array.from({ length: left * 2 }, () => now),
        colors[color],
      );
    }
  }

  for (let row = y + 1; row < y + h - 1; row += 1) {
    const cell = screen.cells[row]?.[x + left];

    screen.put(x + left, row, cell?.text === '┤' ? '┤' : '│', colors.line);
  }

  drawDisks(screen, { x: x + left, y, w: w - left, h }, tick, colors);
};

const drawTraffic = (screen: Screen, area: Box, tick: number, colors: Colors) => {
  const { x, y, h } = area;

  box(screen, area, colors.line);
  tab(screen, x + 2, y, 'download', -1, colors.line, colors);
  tab(screen, x + 2, y + h - 1, 'upload', -1, colors.line, colors, true);

  const lines = [
    [
      `▼ ${(412 + wobble(tick * 0.5, 61) * 180).toFixed(0)} KiB/s`,
      '▼ Top:   1.21 MiB',
      '▼ Total: 48.6 GiB',
      '',
    ],
    [
      `▲ ${(236 + wobble(tick * 0.5, 67) * 120).toFixed(0)} KiB/s`,
      '▲ Top:    874 KiB',
      '▲ Total: 21.3 GiB',
    ],
  ].flat();

  for (const [index, words] of lines.slice(0, h - 2).entries()) {
    screen.put(x + 1, y + 1 + index, words, index % 4 === 0 ? colors.text : colors.muted);
  }
};

const drawNetwork = (screen: Screen, area: Box, samples: readonly Sample[], colors: Colors) => {
  const line = colors.boxes.net;
  const { x, y, w, h } = area;

  box(screen, area, line);
  tab(screen, x + 2, y, '³net', 0, line, colors);
  tab(
    screen,
    tab(screen, tab(screen, x + w - 30, y, 'sync', 1, line, colors), y, 'auto', 0, line, colors),
    y,
    'zero',
    0,
    line,
    colors,
  );
  tab(screen, x + w - 12, y, '←b en0 n→', 0, line, colors);

  const inner = {
    x: x + w - 20,
    y: y + 1 + Math.max(0, Math.floor((h - 11) / 2)),
    w: 19,
    h: Math.min(9, h - 2),
  };

  const traffic = (seed: number) =>
    samples.map((sample) => Math.max(2, 34 + wobble(sample.tick * 0.5, seed) * 46));

  const half = Math.ceil((h - 2) / 2);

  graph(screen, { x: x + 1, y: y + 1, w: w - 21, h: half }, traffic(61), colors.download);
  graph(
    screen,
    { x: x + 1, y: y + 1 + half, w: w - 21, h: h - 2 - half },
    traffic(67),
    colors.upload,
    true,
  );
  screen.put(x + 1, y + 1, '1.2M', colors.dim);
  screen.put(x + 1, y + h - 2, '1.2M', colors.dim);
  drawTraffic(screen, inner, samples.at(-1)?.tick ?? 0, colors);
};

const processRows = (now: Sample) =>
  [
    { pid: 47_906, name: OVEN, mem: '1.9G', cpuAt: ovenAt },
    ...PROCESSES.map(({ cpu, ...process }, index) => ({
      ...process,
      cpuAt: ({ tick }: Sample) =>
        Math.max(0, cpu + wobble(Math.floor(tick / 5), index + 80) * 0.05 * Math.ceil(cpu)),
    })),
  ].toSorted((a, b) => b.cpuAt(now) - a.cpuAt(now));

const drawProcesses = (screen: Screen, area: Box, samples: readonly Sample[], colors: Colors) => {
  const line = colors.boxes.proc;
  const { x, y, w, h } = area;
  const now = samples.at(-1) ?? { tick: 0, since: undefined };
  const names = w - 2 - 35;

  box(screen, area, line);
  tab(screen, tab(screen, x + 2, y, '⁴proc', 0, line, colors), y, 'filter', 0, line, colors);
  tab(screen, x + w - 24, y, 'tree', 3, line, colors);
  tab(screen, x + w - 18, y, '← cpu direct →', 0, line, colors);
  screen.put(x + w - 4, y, '→', colors.accent, { bold: true });

  screen.put(
    x + 1,
    y + 1,
    `${'Pid:'.padStart(8)} ${'Program:'.padEnd(names)} ${'User:'.padEnd(5)} ${'MemB'.padStart(5)}${'Cpu%'.padStart(11)} ↑`,
    colors.text,
    { bold: true },
  );

  const rows = processRows(now);
  const room = h - 3;

  for (const [index, { pid, name, mem, cpuAt }] of rows.slice(0, room).entries()) {
    const row = y + 2 + index;
    const cpu = cpuAt(now);
    const first = index === 0;
    const text = first ? colors.text : mixHex(colors.text, colors.dim, Math.min(1, index / room));
    const on = first ? colors.selected : '';
    const style = { on, bold: first };

    screen.put(x + 1, row, ' '.repeat(w - 3), text, style);
    screen.put(x + 1, row, String(pid).padStart(8), text, style);
    screen.put(x + 10, row, name.slice(0, names), text, style);
    screen.put(x + 11 + names, row, 'chell', text, style);
    screen.put(x + 17 + names, row, mem.padStart(5), first ? text : colors.muted, style);
    graph(screen, { x: x + 23 + names, y: row, w: 5, h: 1 }, samples.map(cpuAt), colors.load);

    const share = cpu >= 99.95 ? '100' : cpu.toFixed(1);

    screen.put(
      x + 29 + names,
      row,
      share.padStart(4),
      first ? text : shade(colors.load, cpu),
      style,
    );
  }

  screen.put(x + w - 2, y + 2, '█', colors.muted);
  screen.put(x + w - 2, y + h - 2, '↓', colors.text);

  let at = tab(screen, x + 2, y + h - 1, '↑ select ↓', 0, line, colors, true);

  screen.put(at - 2, y + h - 1, '↓', colors.accent, { bold: true });
  at = tab(screen, at, y + h - 1, 'info ↵', 5, line, colors, true);
  tab(screen, at, y + h - 1, 'signals', 0, line, colors, true);
  tab(screen, x + w - 9, y + h - 1, `1/${rows.length}`.padStart(5), -1, line, colors, true);
};

const frame = (
  { columns, rows }: { columns: number; rows: number },
  samples: readonly Sample[],
  theme: Theme,
) => {
  const colors = colorsOf(theme);
  const screen = screenOf(columns, rows);
  const cpu = Math.max(13, Math.ceil(rows * 0.32));
  const memory = Math.ceil((rows - cpu) * 0.58);
  const left = Math.round(columns * 0.45);
  const now = samples.at(-1) ?? { tick: 0, since: undefined };

  drawCpu(screen, { x: 0, y: 0, w: columns, h: cpu }, samples, colors);
  drawMemory(screen, { x: 0, y: cpu, w: left, h: memory }, now, colors);
  drawNetwork(screen, { x: 0, y: cpu + memory, w: left, h: rows - cpu - memory }, samples, colors);
  drawProcesses(screen, { x: left, y: cpu, w: columns - left, h: rows - cpu }, samples, colors);

  return printed(screen);
};

/**
 * btop as a script plays it, the same in every run: a stuck oven has the whole machine until it is
 * restarted. Drawn from Visor's theme, with nothing of the machine it runs on.
 */
export const createPlayedBtop = (theme: () => Theme) => {
  const viewers = new Set<(text: string) => void>();
  let size = { columns: 80, rows: 24 };
  let restarted: number | undefined;
  let tick = HISTORY;

  const samples: Sample[] = Array.from({ length: HISTORY }, (_, at) => ({
    tick: at,
    since: undefined,
  }));

  const draw = () => {
    if (viewers.size === 0) return;

    const text = frame(size, samples, theme());

    for (const show of viewers) show(text);
  };

  // Nothing happens before somebody looks, so everybody sees the same.
  const beat = () => {
    if (viewers.size === 0) return;

    samples.push({ tick, since: restarted === undefined ? undefined : tick - restarted });
    samples.shift();
    tick += 1;
    draw();
  };

  const timer = setInterval(beat, TICK_MS);

  return {
    play: (show: (text: string) => void) => {
      viewers.add(show);
      draw();

      return () => {
        viewers.delete(show);
      };
    },
    sized: (next: typeof size) => {
      size = { ...next };
      draw();
    },
    restartOven: () => {
      restarted = tick;
      beat();
    },
    stop: () => clearInterval(timer),
  };
};
