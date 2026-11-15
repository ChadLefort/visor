// Writes the frame's icons from the repository's lucide-react: `bun run --cwd apps/frame icons`.
// `frame-icons.test.ts` checks that the written files are what this makes.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The icons the owner may give tabs and cards, by Lucide name, with what searching finds them by. */
const OWNER: [string, string][] = [
  ['house', 'Home, house'],
  ['sofa', 'Living room, sofa, couch'],
  ['bed-double', 'Bedroom, bed'],
  ['baby', 'Baby, nursery'],
  ['bath', 'Bathroom, bath'],
  ['utensils', 'Kitchen, dining'],
  ['refrigerator', 'Fridge, refrigerator'],
  ['washing-machine', 'Laundry, washer'],
  ['warehouse', 'Garage'],
  ['car', 'Car, driveway'],
  ['door-closed', 'Door, closed'],
  ['door-open', 'Door, open'],
  ['bell', 'Doorbell, bell'],
  ['bell-ring', 'Doorbell ringing, alert'],
  ['video', 'Camera, video'],
  ['cctv', 'Security camera, CCTV'],
  ['eye', 'Watch, eye'],
  ['shield', 'Security, alarm, shield'],
  ['lock', 'Lock, locked'],
  ['lock-open', 'Unlocked, lock open'],
  ['key-round', 'Key'],
  ['lightbulb', 'Light, bulb'],
  ['lamp', 'Lamp'],
  ['lamp-desk', 'Desk lamp, office'],
  ['blinds', 'Blinds, shades, cover'],
  ['fan', 'Fan'],
  ['thermometer', 'Temperature, thermostat'],
  ['snowflake', 'Cool, snow, winter'],
  ['flame', 'Heat, fire'],
  ['droplets', 'Humidity, water'],
  ['wind', 'Wind, air'],
  ['sun', 'Sun, day'],
  ['moon', 'Night, moon'],
  ['cloud-sun', 'Weather'],
  ['umbrella', 'Rain, umbrella'],
  ['plug', 'Plug, outlet, switch'],
  ['power', 'Power'],
  ['zap', 'Energy, electricity'],
  ['battery', 'Battery'],
  ['wifi', 'Network, wifi'],
  ['tv', 'TV, television'],
  ['speaker', 'Speaker, audio'],
  ['eighth-notes', 'Music, notes'],
  ['gamepad-2', 'Games, console'],
  ['monitor', 'Computer, monitor'],
  ['calendar', 'Calendar, events, today'],
  ['list-checks', 'To-dos, list'],
  ['layout-grid', 'All, every room, grid'],
  ['clock', 'Clock, time'],
  ['briefcase', 'Work, office'],
  ['dog', 'Dog, pet'],
  ['cat', 'Cat, pet'],
  ['bot', 'Vacuum, robot'],
  ['flower-2', 'Garden, flower'],
  ['trees', 'Yard, outside, trees'],
  ['heart', 'Favorite, heart'],
];

/** The frame's own icons, for its controls and kinds: its name for each, and the Lucide icon. */
const GLYPHS: [string, string][] = [
  ['arrowDown', 'arrow-down'],
  ['arrowUp', 'arrow-up'],
  ['arrowUpDown', 'arrow-up-down'],
  ['back', 'chevron-left'],
  ['blinds', 'blinds'],
  ['bot', 'bot'],
  ['brush', 'paintbrush'],
  ['bulb', 'lightbulb'],
  ['calendar', 'calendar'],
  ['calendarCheck', 'calendar-check'],
  ['camera', 'video'],
  ['check', 'check'],
  ['clock', 'clock'],
  ['close', 'x'],
  ['door', 'door-closed'],
  ['droplet', 'droplet'],
  ['droplets', 'droplets'],
  ['eye', 'eye'],
  ['fan', 'fan'],
  ['fence', 'fence'],
  ['flame', 'flame'],
  ['forward', 'chevron-right'],
  ['garage', 'warehouse'],
  ['gauge', 'gauge'],
  ['house', 'house'],
  ['laptop', 'laptop'],
  ['link', 'link'],
  ['listChecks', 'list-checks'],
  ['locate', 'locate'],
  ['lock', 'lock'],
  ['mapPin', 'map-pin'],
  ['messageSquare', 'message-square'],
  ['mic', 'mic'],
  ['minus', 'minus'],
  ['monitor', 'monitor'],
  ['next', 'skip-forward'],
  ['notes', 'text-align-start'],
  ['pause', 'pause'],
  ['photos', 'image'],
  ['play', 'play'],
  ['plus', 'plus'],
  ['power', 'power'],
  ['previous', 'skip-back'],
  ['repeat', 'repeat'],
  ['repeatOne', 'repeat-1'],
  ['scene', 'sparkles'],
  ['server', 'server'],
  ['settings', 'settings'],
  ['shield', 'shield'],
  ['shieldCheck', 'shield-check'],
  ['shuffle', 'shuffle'],
  ['snowflake', 'snowflake'],
  ['speaker', 'speaker'],
  ['stop', 'square'],
  ['sunrise', 'sunrise'],
  ['sunset', 'sunset'],
  ['thermometer', 'thermometer'],
  ['umbrella', 'umbrella'],
  ['unlock', 'lock-open'],
  ['user', 'user'],
  ['volume', 'volume-2'],
  ['window', 'grid-2x2'],
];

/** The frame's icons drawn filled rather than stroked. */
const FILLED = ['pause', 'play'];

/**
 * The weather's icons, by Lucide name, apart from the rest so the photos' weather line loads only
 * these. A two-tone one says where its second part starts and each part's tone.
 */
const WEATHER: [string, { at: number; tones: [string, string] }?][] = [
  ['sun'],
  ['moon'],
  ['cloud'],
  ['cloud-sun', { at: 5, tones: ['sun', 'cloud'] }],
  ['cloud-rain', { at: 1, tones: ['cloud', 'rain'] }],
  ['cloud-rain-wind', { at: 1, tones: ['cloud', 'rain'] }],
  ['cloud-lightning', { at: 1, tones: ['cloud', 'bolt'] }],
  ['cloud-snow', { at: 1, tones: ['cloud', 'snow'] }],
  ['cloud-hail', { at: 1, tones: ['cloud', 'snow'] }],
  ['cloud-fog'],
  ['wind'],
  ['triangle-alert'],
];

type Node = [string, Record<string, string>][];

// An icon's elements by its Lucide name, following a renamed icon's module to the one it names now.
const nodeOf = async (name: string): Promise<Node> => {
  const path = join(root, `node_modules/lucide-react/dist/esm/icons/${name}.mjs`);
  const alias = /export \{ default \} from '\.\/([\w-]+)\.mjs'/.exec(await Bun.file(path).text());

  if (alias?.[1]) return nodeOf(alias[1]);

  const module = await import(path);

  return (module.__iconData.node as [string, Record<string, string | number>][]).map(
    ([tag, attributes]) => [
      tag,
      Object.fromEntries(
        Object.entries(attributes)
          .filter(([key]) => key !== 'key')
          .map(([key, value]) => [key, String(value)]),
      ),
    ],
  );
};

const nodes = (node: Node, indent: string) =>
  node.map(
    ([tag, attributes]) => `${indent}[${JSON.stringify(tag)}, ${JSON.stringify(attributes)}],`,
  );

const LICENSE = `/*
 * Lucide icons (https://lucide.dev), ISC License, Copyright (c) Lucide Icons and Contributors; some
 * derive from Feather, MIT License, Copyright (c) 2013-present Cole Bemis. Each is its SVG elements
 * on a 24 by 24 grid, drawn with a 2 px round stroke and no fill.
 */`;

/** Formats a written file as `bun fmt` would, so the files on disk stay as this makes them. */
const formatted = async (path: string, text: string) => {
  const child = Bun.spawn(['bun', 'fmt', '--stdin-filepath', path], {
    cwd: root,
    stdin: new Blob([text]),
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const [out, error, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  if (code !== 0) throw new Error(`bun fmt failed on ${path}: ${error}`);

  return out;
};

// The owner's icons: their names alone, which the stream's schemas need, and their shapes.
const ownerFiles = async (header: string) => {
  const owner = await Promise.all(
    OWNER.map(async ([name, label]) => ({ name, label, node: await nodeOf(name) })),
  );

  const names = `${header}

/** The icons a frame's tabs and cards may use, by name, in the order the picker shows them. */
export const FRAME_ICON_NAMES = [
${owner.map(({ name }) => `  '${name}',`).join('\n')}
] as const;
`;

  const icons = `${header}
import { FRAME_ICON_NAMES } from './frame-icon-names';

${LICENSE}

/** One of the icons the owner may give a tab or a card. */
export type FrameIconName = (typeof FRAME_ICON_NAMES)[number];

/** An SVG element: its tag, like \`path\` or \`circle\`, and its attributes. */
export type FrameIconElement = readonly [tag: string, attributes: Readonly<Record<string, string>>];

/** An icon: what searching finds it by, and its elements. */
export type FrameIcon = { label: string; node: readonly FrameIconElement[] };

/** The icons a frame's tabs and cards may use, so Settings and both frames draw the same shapes. */
export const FRAME_ICONS: Readonly<Record<FrameIconName, FrameIcon>> = {
${owner
  .map(
    ({ name, label, node }) =>
      `  '${name}': {\n    label: ${JSON.stringify(label)},\n    node: [\n${nodes(node, '      ').join('\n')}\n    ],\n  },`,
  )
  .join('\n')}
};
`;

  return {
    'packages/shared/src/frame-icon-names.ts': names,
    'packages/shared/src/frame-icons.ts': icons,
  };
};

// The frame's own icons, and the weather's apart from them.
const glyphFiles = async (header: string) => {
  const glyphs = await Promise.all(
    GLYPHS.map(async ([name, lucide]) => ({ name, node: await nodeOf(lucide) })),
  );

  const weather = await Promise.all(
    WEATHER.map(async ([name, parts]) => ({ name, parts, node: await nodeOf(name) })),
  );

  const frameGlyphs = `${header}
import type { FrameIconElement } from './frame-icons';

${LICENSE}

/** The frame's own icons, for its controls and kinds, by the frame's name for each. */
export const FRAME_GLYPHS = {
${glyphs.map(({ name, node }) => `  ${name}: [\n${nodes(node, '    ').join('\n')}\n  ],`).join('\n')}
} as const satisfies Record<string, readonly FrameIconElement[]>;

export type FrameGlyphName = keyof typeof FRAME_GLYPHS;

/** The icons drawn filled rather than stroked. */
export const FRAME_FILLED_GLYPHS: readonly FrameGlyphName[] = [${FILLED.map((name) => `'${name}'`).join(', ')}];
`;

  const weatherGlyphs = `${header}
import type { FrameIconElement } from './frame-icons';
import type { FrameWeatherTone } from './frame-weather-colors';

${LICENSE}

/** The weather's icons, by Lucide name, which the frames load apart from their other icons. */
export const FRAME_WEATHER_GLYPHS = {
${weather.map(({ name, node }) => `  '${name}': [\n${nodes(node, '    ').join('\n')}\n  ],`).join('\n')}
} as const satisfies Record<string, readonly FrameIconElement[]>;

export type FrameWeatherGlyphName = keyof typeof FRAME_WEATHER_GLYPHS;

/** A two-tone icon's parts: the elements before \`at\` take the first tone, the rest the second. */
export type FrameGlyphParts = { at: number; tones: readonly [FrameWeatherTone, FrameWeatherTone] };

/** The two-tone weather icons: partly cloudy a yellow sun with a grey cloud, rain a grey cloud with blue drops. */
export const FRAME_WEATHER_GLYPH_PARTS: Partial<Record<FrameWeatherGlyphName, FrameGlyphParts>> = {
${weather
  .flatMap(({ name, parts }) =>
    parts
      ? [`  '${name}': { at: ${parts.at}, tones: ['${parts.tones[0]}', '${parts.tones[1]}'] },`]
      : [],
  )
  .join('\n')}
};
`;

  return {
    'packages/shared/src/frame-glyphs.ts': frameGlyphs,
    'packages/shared/src/frame-weather-glyphs.ts': weatherGlyphs,
  };
};

/** Every file this writes, by its path from the repository's root, as it should read. */
export const frameIconFiles = async (): Promise<Record<string, string>> => {
  const { version } = await Bun.file(join(root, 'node_modules/lucide-react/package.json')).json();
  const header = `// Generated by tooling/frame-icons.ts from lucide-react ${version}. Don't edit by hand.`;
  const files = { ...(await ownerFiles(header)), ...(await glyphFiles(header)) };

  return Object.fromEntries(
    await Promise.all(
      Object.entries(files).map(
        async ([path, text]) => [path, await formatted(path, text)] as const,
      ),
    ),
  );
};

if (import.meta.main)
  for (const [path, text] of Object.entries(await frameIconFiles())) {
    await Bun.write(join(root, path), text);
    console.log(`Wrote ${path}`);
  }
