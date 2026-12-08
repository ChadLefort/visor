export type Scenario = {
  title: string;
  end: string;
  seed: number;
  subjects: readonly string[];
  verbs: readonly string[];
  objects: readonly string[];
  tails: readonly string[];
  files: readonly string[];
  commands: readonly string[];
  code: readonly string[];
  output: readonly string[];
  identifiers: readonly string[];
  cells: readonly string[];
  helpers: readonly string[];
  artifacts: readonly string[];
  colors: readonly string[];
  site: string;
  otherTool: string;
};

const VERBS = ['needs', 'gets', 'could use', 'already has', 'should keep', 'is waiting on'];

const garden: Scenario = {
  title: 'Plan the Linden Street community garden with me',
  end: 'That is the whole garden plan for this season.',
  seed: 0x6a_72_64_6e,
  subjects: [
    'The north bed',
    'The compost bay',
    'The herb spiral',
    'The rain barrel',
    'The seed library',
    'The tool shed',
    'The bean trellis',
    'The path by the gate',
    'The pollinator strip',
    'The watering rota',
  ],
  verbs: VERBS,
  objects: [
    'two more bags of leaf mulch',
    'sun until early afternoon',
    'a volunteer every Saturday',
    'four rows of bush beans',
    'a label at each end',
    'a fresh coat of linseed oil',
    'a spot closer to the tap',
    'room for the marigolds',
    'a second hose reel',
    'the plot map Odile drew',
  ],
  tails: [
    '',
    ' before the spring planting',
    ' once the last frost passes',
    ' if the budget allows',
    ', says Tobias',
    ' by the next work day',
  ],
  files: [
    'garden/plots.md',
    'garden/rota.csv',
    'garden/beds/north.md',
    'garden/beds/herbs.md',
    'garden/compost-log.txt',
    'garden/budget.csv',
    'garden/seed-library.md',
  ],
  commands: [
    'ls garden/beds',
    'wc -l garden/rota.csv',
    'grep -n mulch garden/plots.md',
    'head -20 garden/budget.csv',
    'sort garden/seed-library.md',
    'cat garden/compost-log.txt',
  ],
  code: [
    "const beds = ['north', 'south', 'herbs', 'beans'];",
    'const rota = volunteers.map((name, week) => ({ name, week }));',
    'export const mulchBags = (beds: number) => beds * 2;',
    "if (bed.sun < 6) bed.crop = 'lettuce';",
    'total += row.cost;',
    'console.log(bed.name, bed.crop);',
  ],
  output: [
    'north bed: tomatoes, basil, marigolds',
    'week 3: Odile, Tobias, Hanne',
    'compost bay 2: turned, warm, 54 C',
    'budget line 7: linseed oil 18.50',
    'seed library: 42 packets, 9 out',
    'rain barrel: two thirds full',
  ],
  identifiers: ['plots.md', 'rota.csv', 'mulchBags', 'bed.crop', 'northBed', 'compost-log.txt'],
  cells: ['north', 'south', 'herbs', 'beans', 'sun', 'shade', 'Sat', 'Sun', '6 h', 'yes', 'no'],
  helpers: ['Plot planner', 'Seed counter', 'Rota checker'],
  artifacts: ['Garden plot map', 'Watering rota', 'Seed library list'],
  colors: ['#6b8f4e', '#c9a66b', '#8fb3c9', '#d9d2b6'],
  site: 'https://garden.example/guides/',
  otherTool: 'garden_almanac',
};

const hives: Scenario = {
  title: 'Build the Clover Hill hive log app',
  end: 'The hive log app is ready for the first spring inspection.',
  seed: 0x68_69_76_65,
  subjects: [
    'The hive card',
    'The frame counter',
    'The honey chart',
    'The queen badge',
    'The inspection form',
    'The swarm alert',
    'The apiary map',
    'The smoker reminder',
    'The pollen gauge',
    'The sync banner',
  ],
  verbs: VERBS,
  objects: [
    'a note after every inspection',
    'a count of capped frames',
    'a softer amber in dark mode',
    'a retry when the hive scale drops',
    'its own test',
    'room for ten frames per box',
    'the units the settings pick',
    'a label for screen readers',
    'a smaller icon on narrow phones',
  ],
  tails: [
    '',
    ' on the small simulator',
    ' after the next sync',
    ' before the honey harvest',
    ', as Priya asked',
    ' in the nightly build',
  ],
  files: [
    'hives/src/frames.ts',
    'hives/src/honey.ts',
    'hives/src/hive-card.tsx',
    'hives/src/scale.ts',
    'hives/test/inspections.test.ts',
    'hives/src/settings.tsx',
    'hives/README.md',
  ],
  commands: [
    'bun test hives',
    'bun run hives:lint',
    'git diff --stat',
    'ls hives/src',
    'grep -rn swarm hives/src',
    'bun run hives:build',
  ],
  code: [
    'export const cappedShare = (capped: number, frames: number) => capped / frames;',
    'const heaviest = Math.max(...boxes.map((box) => box.weight));',
    "if (frames < 4) showAlert('weak-colony');",
    'await scale.start({ every: 60_000 });',
    'expect(cappedShare(5, 10)).toBe(0.5);',
    "return { label: 'Brood', value: percent };",
  ],
  output: [
    '(pass) frame counter stops at ten [0.4ms]',
    '(pass) honey chart counts capped frames [0.2ms]',
    'hives/src/scale.ts:41: retry after 3 s',
    'hive card: 412 x 180 at 2x',
    'hive 3: queen seen, 8 frames, calm',
    'build: 1.84 MB, 212 modules',
  ],
  identifiers: ['cappedShare', 'scale.ts', 'frames()', 'HiveCard', 'hives:build', 'swarmLimit'],
  cells: ['hive 1', 'hive 2', 'queen', 'frames', 'kg', 'calm', 'busy', 'Mon', 'Thu', 'ok', 'late'],
  helpers: ['Hive reviewer', 'Layout checker', 'Test runner'],
  artifacts: ['Hive card sketch', 'Inspection checklist', 'Harvest notes'],
  colors: ['#d89b2b', '#f4d58d', '#6b4f2a', '#fff4d6'],
  site: 'https://hives.example/docs/',
  otherTool: 'hive_scale',
};

export const SHAPED_CHATS = { 'long-study-chat': garden, 'long-ticket-chat': hives } as const;
