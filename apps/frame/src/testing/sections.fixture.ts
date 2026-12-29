import type { FrameVacuumMap, FrameVacuumUpkeep } from '@visor/frame-shared/devices/vacuum';
import { defaultCardSize, findSpot, firstRow } from '@visor/frame-shared/layout/layout';
import type { FrameCalendar } from '@visor/frame-shared/wire/calendar';
import type { FrameCameraToday } from '@visor/frame-shared/wire/camera';
import { FRAME_SENSOR_RANGES } from '@visor/frame-shared/wire/devices';
import type { FrameMediaQueue, FrameSensorHistory } from '@visor/frame-shared/wire/devices';
import { DEFAULT_FRAME_LAYOUT, FRAME_BRIGHTNESS_DEFAULT } from '@visor/frame-shared/wire/frame';
import type {
  FrameCard,
  FrameChat,
  FrameEntity,
  FrameForecast,
  FrameHistory,
  FrameHome,
  FrameLayout,
  FramePhotoChoices,
  FramePhotos,
  FrameTheme,
  FrameToday,
  FrameVoice,
} from '@visor/frame-shared/wire/frame';
import type { ReplyBlock, ReplyInline } from '@visor/frame-shared/wire/reply';
import type { FrameServers } from '@visor/frame-shared/wire/servers';
import { colorTokens } from '@visor/frame/build/tokens';
import { chipTime } from '@visor/shared/calendar/calendar-view';
import { summarizeTemperatures } from '@visor/shared/integrations/beszel-format';

const HOUR = 3_600_000;

export const FIXTURE_CHAT = 'chat-5b8f2c1e-6a3d-4f7b-9c2e-1d4a7b9e3f60';

export const FIXTURE_LINKED_CHAT = 'linked~m3~chat-7d2e9a41-3c5b-4e8f-a1d6-9b0c2e4f6a83';

const MAC_M3 = { name: 'Mac M3', color: '#569cd6', ink: '#1b1f24', icon: 'laptop' } as const;

const at = (now: number, hours: number) => new Date(now + hours * HOUR).toISOString();

const day = (now: number, days: number, timeZone?: string) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now + days * 24 * HOUR);

  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value;

  return `${part('year')}-${part('month')}-${part('day')}`;
};

export const fixtureToday = (now: number, timeZone?: string): FrameToday => ({
  weather: { temperature: 48, unit: '°F', condition: 'partlycloudy', high: 54, low: 39 },
  events: [
    {
      id: 'standup',
      title: 'Standup',
      start: at(now, 1.8),
      end: at(now, 2),
      allDay: false,
      calendar: 'Work',
    },
    {
      id: 'dentist',
      title: 'Dentist',
      start: at(now, 4.3),
      end: at(now, 5),
      allDay: false,
      calendar: 'Family',
      location: 'Maple Dental, 12 Main St',
      notes: 'Bring the insurance card.\nAsk about the night guard.',
    },
    {
      id: 'soccer',
      title: 'Soccer practice',
      start: at(now, 10.8),
      end: at(now, 12),
      allDay: false,
    },
  ],
  tomorrow: {
    id: 'tomorrow',
    title: 'Standup',
    start: at(now, 25.8),
    end: at(now, 26),
    allDay: false,
  },
  todos: [
    {
      id: 'plumber',
      title: 'Call the plumber',
      due: day(now, -1, timeZone),
      overdue: true,
      done: false,
      notes: 'The kitchen sink drains slowly. Ask for Thursday morning.',
      links: [
        { kind: 'chat', label: 'Porch lights at sunset', chat: FIXTURE_CHAT },
        { kind: 'chat', label: 'TEST-1187 Fix the export' },
        { kind: 'web', label: 'plumbing.example.com' },
      ],
    },
    {
      id: 'filter',
      title: 'Replace furnace filter',
      due: day(now, 0, timeZone),
      overdue: false,
      done: false,
    },
    {
      id: 'oil',
      title: 'Book the oil change',
      due: day(now, 1, timeZone),
      overdue: false,
      done: false,
      repeats: true,
    },
    {
      id: 'gutters',
      title: 'Clean the gutters',
      due: day(now, 3, timeZone),
      overdue: false,
      done: false,
    },
    {
      id: 'passport',
      title: 'Renew passport',
      due: day(now, 15, timeZone),
      overdue: false,
      done: false,
    },
    { id: 'ink', title: 'Order printer ink', overdue: false, done: false },
    { id: 'recycling', title: 'Take out recycling', overdue: false, done: true },
  ],
  needs: [
    {
      id: 'TEST-1234',
      kind: 'approval',
      title: 'Fix the export timeout on large boards',
      ref: 'TEST-1234',
      detail: 'Validate passed',
      actions: [
        { id: 'approve', label: 'Start Publish', primary: true },
        { id: 'snooze', label: 'Snooze' },
      ],
    },
    {
      id: 'kitchen-question',
      kind: 'question',
      title: 'Turn them on at sunset on weekdays only, or every day?',
      detail: 'Kitchen lights',
      actions: [
        { id: 'reply:0', label: 'Weekdays' },
        { id: 'reply:1', label: 'Every day' },
      ],
      chat: FIXTURE_CHAT,
    },
  ],
  needsCount: 2,
  working: [
    {
      id: 'TEST-1187',
      title: 'Implement',
      ref: 'TEST-1187',
      stage: 'Implement',
      detail: 'running tests',
      running: true,
    },
    {
      id: `agent:${FIXTURE_CHAT}`,
      title: 'Porch lights at sunset',
      running: true,
      chat: FIXTURE_CHAT,
    },
    {
      id: 'linked:sync',
      title: 'Sync the photo albums',
      detail: 'Mac M3',
      running: true,
      chat: FIXTURE_LINKED_CHAT,
      instance: MAC_M3,
    },
    { id: 'deps', title: 'Dependency check', running: false, next: at(now, 18) },
  ],
});

const text = (words: string): ReplyInline => ({ kind: 'text', text: words });

const paragraph = (...children: ReplyInline[]): ReplyBlock => ({ kind: 'paragraph', children });

const said = (
  id: string,
  from: 'owner' | 'visor',
  blocks: ReplyBlock[],
): FrameChat['messages'][number] => ({ id, from, text: '', blocks });

const PORCH_REPLY: ReplyBlock[] = [
  paragraph(
    text('Yes. I can add a '),
    { kind: 'strong', children: [text('Home Assistant automation')] },
    text(' for the porch lights:'),
  ),
  {
    kind: 'list',
    ordered: true,
    start: 1,
    items: [
      [paragraph(text('Turn them '), { kind: 'em', children: [text('on')] }, text(' at sunset'))],
      [
        paragraph(text('Turn them off at '), { kind: 'code', text: '23:00' }),
        {
          kind: 'list',
          ordered: false,
          start: 1,
          items: [[paragraph(text('only on days someone is home'))]],
        },
      ],
    ],
  },
  {
    kind: 'table',
    head: [
      { align: 'left', children: [text('When')] },
      { align: 'center', children: [text('Lights')] },
      { align: 'right', children: [text('Brightness')] },
    ],
    rows: [
      ['Sunset', 'On', '80%'],
      ['11 PM', 'Off', '0%'],
    ].map(([when = '', lights = '', brightness = '']) => [
      { align: 'left', children: [text(when)] },
      { align: 'center', children: [text(lights)] },
      { align: 'right', children: [text(brightness)] },
    ]),
  },
  {
    kind: 'code',
    text: [
      'trigger:',
      '  - platform: sun',
      '    event: sunset',
      'action:',
      '  - service: light.turn_on',
      '    target:',
      '      entity_id: light.porch',
    ].join('\n'),
  },
  {
    kind: 'quote',
    blocks: [
      paragraph(
        text('Sunset moves through the year, so this follows the sun rather than the clock.'),
      ),
    ],
  },
  paragraph(
    text('See '),
    {
      kind: 'link',
      href: 'https://www.home-assistant.io/docs/automation/',
      children: [text('the automation docs')],
    },
    text(' for how it works.'),
  ),
];

export const fixtureChat = (): FrameChat => ({
  title: 'Porch lights at sunset',
  running: true,
  messages: [
    said('m1', 'owner', [paragraph(text('Can the porch lights come on at sunset?'))]),
    said('m2', 'visor', PORCH_REPLY),
    said('m3', 'owner', [
      paragraph(text('Weekdays only, with '), { kind: 'code', text: 'condition: time' }, text(':')),
      { kind: 'code', text: 'weekday: [mon, tue, wed, thu, fri]' },
    ]),
    said('m4', 'visor', [paragraph(text('Setting it up for Monday to Friday now.'))]),
    said('m5', 'owner', [
      paragraph(text('@glados can the porch camera still see the steps then?')),
    ]),
    {
      ...said('m6', 'visor', [
        paragraph(
          text(
            'Yes. With the porch lights at 80%, the porch camera picks out every step, and its night mode stays off until ',
          ),
          { kind: 'strong', children: [text('11 PM')] },
          text('.'),
        ),
      ]),
      instance: { name: 'GLaDOS', color: '#4ec9b0', ink: '#1b1f24', icon: 'server' },
    },
  ],
});

export const fixtureLinkedChat = (): FrameChat => ({
  title: 'Sync the photo albums',
  running: true,
  on: 'Mac M3',
  instance: MAC_M3,
  messages: [
    said('l1', 'owner', [paragraph(text('Copy this year’s albums to the frame’s album.'))]),
    said('l2', 'visor', [paragraph(text('Copying 1,204 photos now. About ten minutes left.'))]),
  ],
});

const entity = (
  fields: Partial<FrameEntity> & Pick<FrameEntity, 'id' | 'kind' | 'name' | 'state'>,
) => ({
  sensitive: false,
  ...fields,
});

export const fixtureHome = (): FrameHome => ({
  connected: true,
  areas: [
    { id: 'kitchen', name: 'Kitchen', icon: 'utensils' },
    { id: 'living', name: 'Living room', icon: 'sofa' },
    { id: 'outside', name: 'Outside' },
    { id: 'office', name: 'Office' },
  ],
  entities: [
    entity({
      id: 'climate.thermostat',
      kind: 'climate',
      name: 'Thermostat',
      area: 'living',
      state: 'cool',
      current: 72,
      target: 71,
      unit: '°F',
      humidity: 41,
      hvacAction: 'idle',
      hvacModes: ['off', 'heat', 'cool'],
      fanMode: 'auto',
      fanModes: ['on', 'auto', 'diffuse'],
      preset: 'PermanentHold',
      presets: ['NoHold', 'HoldUntil', 'PermanentHold', 'TemporaryHold', 'VacationHold'],
    }),
    entity({
      id: 'light.kitchen_ceiling',
      kind: 'light',
      name: 'Kitchen ceiling',
      area: 'kitchen',
      state: 'on',
      brightness: 80,
      colorTemp: 2700,
      minColorTemp: 2200,
      maxColorTemp: 6500,
    }),
    entity({
      id: 'light.island',
      kind: 'light',
      name: 'Island pendants',
      area: 'kitchen',
      state: 'on',
      brightness: 60,
      colorTemp: 2200,
      minColorTemp: 2200,
      maxColorTemp: 6500,
    }),
    entity({
      id: 'light.living_lamp',
      kind: 'light',
      name: 'Living room lamp',
      area: 'living',
      state: 'off',
    }),
    entity({
      id: 'light.porch',
      kind: 'light',
      name: 'Porch light',
      area: 'outside',
      state: 'off',
    }),
    entity({
      id: 'lock.front_door',
      kind: 'lock',
      name: 'Front door',
      area: 'outside',
      state: 'locked',
      sensitive: true,
      battery: 82,
      doorOpen: false,
    }),
    entity({
      id: 'sensor.living_temperature',
      kind: 'sensor',
      name: 'Temperature',
      area: 'living',
      state: '71.7',
      unit: '°F',
    }),
    entity({
      id: 'sensor.living_humidity',
      kind: 'sensor',
      name: 'Humidity',
      area: 'living',
      state: '61.8',
      unit: '%',
    }),
    entity({
      id: 'cover.study_desk',
      kind: 'cover',
      name: 'Study Desk',
      area: 'office',
      state: 'closed',
      canStop: true,
    }),
    entity({
      id: 'cover.living_blinds',
      kind: 'cover',
      name: 'Living room blinds',
      area: 'living',
      state: 'open',
      deviceClass: 'blind',
      canStop: true,
      position: 50,
      tilt: 50,
    }),
    entity({
      id: 'cover.garage',
      kind: 'cover',
      name: 'Garage door',
      area: 'outside',
      state: 'closed',
      sensitive: true,
      deviceClass: 'garage',
      canStop: true,
    }),
    entity({
      id: 'media.kitchen',
      kind: 'media',
      name: 'Kitchen speaker',
      area: 'kitchen',
      state: 'playing',
      mediaTitle: 'Morning playlist',
      mediaArtist: 'Bon Iver',
      mediaAlbum: 'Bon Iver',
      mediaDuration: 336,
      mediaPosition: 134,
      mediaPositionAt: new Date().toISOString(),
      mediaSource: 'Spotify',
      mediaArt: 'art1',
      volume: 45,
      muted: false,
      shuffle: false,
      repeat: 'all',
      groupMembers: ['media.kitchen'],
      mediaControls: ['seek', 'volume', 'shuffle', 'repeat', 'group'],
    }),
    entity({
      id: 'binary_sensor.back_door',
      kind: 'binary_sensor',
      name: 'Back door',
      area: 'outside',
      state: 'off',
    }),
    entity({ id: 'switch.fan', kind: 'switch', name: 'Ceiling fan', area: 'living', state: 'off' }),
    entity({
      id: 'fan.bedroom',
      kind: 'fan',
      name: 'Bedroom fan',
      area: 'living',
      state: 'on',
      percentage: 50,
      speeds: 4,
      oscillating: true,
      direction: 'forward',
      preset: 'normal',
      presets: ['normal', 'breeze', 'sleep'],
    }),
    entity({ id: 'scene.movie', kind: 'scene', name: 'Movie', state: 'scening' }),
    entity({ id: 'scene.night', kind: 'scene', name: 'Good night', state: 'scening' }),
  ],
});

export const fixtureSheetEntities = (now = Date.now()): FrameEntity[] => {
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();

  return [
    entity({
      id: 'switch.coffee',
      kind: 'switch',
      name: 'Coffee Maker',
      area: 'kitchen',
      state: 'on',
      since: ago(12),
      power: { value: 1200, unit: 'W' },
    }),
    entity({
      id: 'binary_sensor.mudroom_door',
      kind: 'binary_sensor',
      name: 'Back Door',
      area: 'outside',
      state: 'on',
      deviceClass: 'door',
      since: ago(3),
    }),
    entity({
      id: 'scene.movie_night',
      kind: 'scene',
      name: 'Movie Night',
      area: 'living',
      state: 'scening',
      members: [
        { id: 'light.living_room', name: 'Living room lights', state: 'on' },
        { id: 'cover.living_blinds', name: 'Blinds', state: 'closed' },
        { id: 'media_player.living_room', name: 'Living Room', state: 'idle' },
        { id: 'fan.ceiling', name: 'Ceiling Fan', state: 'off' },
      ],
    }),
    entity({
      id: 'alarm.home',
      kind: 'alarm',
      name: 'Home Alarm',
      state: 'disarmed',
      sensitive: true,
      since: ago(300),
      armModes: ['home', 'away', 'night'],
      code: 'number',
      codeToArm: false,
    }),
    entity({
      id: 'person.resident',
      kind: 'person',
      name: 'Chell',
      state: 'home',
      since: ago(150),
      battery: 76,
    }),
  ];
};

export const fixtureVoice = (
  phase: FrameVoice['phase'] = 'idle',
  fields: Partial<FrameVoice> = {},
): FrameVoice => ({
  phase,
  satellite: 'Kitchen Voice',
  at: new Date().toISOString(),
  ...fields,
});

export const fixturePhotos = (
  seconds = 8,
  order: FramePhotos['order'] = 'album',
  ids: string[] = ['one', 'two', 'three', 'four'],
): FramePhotos => ({
  album: 'Family',
  seconds,
  order,
  photos: ids.map((id) => ({ id })),
});

export const fixturePhotoChoices = (): FramePhotoChoices => ({
  connected: true,
  source: { kind: 'album', id: 'family' },
  order: 'album',
  albums: (
    [
      ['family', 'Family', 412],
      ['trips', 'Trips', 1208],
      ['pets', 'Pets', 96],
      ['garden', 'Garden', 57],
      ['holidays', 'Holidays', 233],
      ['beach', 'Beach week', 148],
      ['house', 'The house', 71],
      ['friends', 'Friends', 389],
      ['favorites', 'Favorites', 64],
      ['test-chambers', 'Test chambers', 1],
    ] as const
  ).map(([id, name, count]) => ({ id, name, count })),
});

export const fixtureTheme = (id: 'one-dark' | 'github-light' | 'dracula'): FrameTheme => ({
  id,
  name: id,
  scheme: id === 'github-light' ? 'light' : 'dark',
  tokens: Object.fromEntries(colorTokens(id)),
});

const HOURLY = [
  [48, 'partlycloudy', 10],
  [48, 'partlycloudy', 10],
  [50, 'sunny', 5],
  [51, 'sunny', 5],
  [53, 'sunny', 0],
  [54, 'partlycloudy', 0],
  [54, 'cloudy', 10],
  [53, 'cloudy', 20],
  [52, 'rainy', 40],
  [50, 'rainy', 60],
  [47, 'rainy', 40],
  [45, 'cloudy', 20],
  [44, 'cloudy', 10],
  [43, 'cloudy', 10],
  [42, 'cloudy', 5],
  [41, 'partlycloudy', 5],
  [40, 'partlycloudy', 0],
  [40, 'partlycloudy', 0],
  [39, 'partlycloudy', 0],
  [39, 'sunny', 0],
  [41, 'sunny', 0],
  [44, 'sunny', 0],
  [47, 'sunny', 0],
  [50, 'partlycloudy', 5],
] as const;

const DAILY = [
  [54, 39, 'partlycloudy', 60],
  [58, 41, 'sunny', 0],
  [61, 44, 'sunny', 0],
  [57, 46, 'cloudy', 20],
  [52, 43, 'rainy', 70],
  [49, 38, 'pouring', 40],
  [47, 35, 'sunny', 0],
] as const;

const celsius = (fahrenheit: number) => Math.round(((fahrenheit - 32) * 5) / 9);

export const fixtureWeather = (
  now: number,
  unit: '°F' | '°C' = '°F',
  timeZone?: string,
): FrameForecast => {
  const degrees = (value: number) => (unit === '°C' ? celsius(value) : value);
  const hour = now - (now % HOUR);

  return {
    now: {
      temperature: degrees(48),
      unit,
      condition: 'partlycloudy',
      high: degrees(54),
      low: degrees(39),
      apparent: degrees(44),
      humidity: 62,
      windSpeed: unit === '°C' ? 13 : 8,
      windBearing: 315,
      windUnit: unit === '°C' ? 'km/h' : 'mph',
      uv: 2,
      dewPoint: degrees(36),
      pressure: unit === '°C' ? 1019 : 30.1,
      pressureUnit: unit === '°C' ? 'hPa' : 'inHg',
      visibility: unit === '°C' ? 16 : 10,
      visibilityUnit: unit === '°C' ? 'km' : 'mi',
      cloudCoverage: 45,
    },
    hourly: HOURLY.map(([temperature, condition, precipitation], index) => ({
      at: new Date(hour + index * HOUR).toISOString(),
      temperature: degrees(temperature),
      condition,
      precipitation,
      windSpeed: (unit === '°C' ? 13 : 8) + (index % 5),
    })),
    daily: DAILY.map(([high, low, condition, precipitation], index) => ({
      date: day(now, index, timeZone),
      high: degrees(high),
      low: degrees(low),
      condition,
      precipitation,
    })),
    sunrise: at(now, -1),
    sunset: at(now, 9),
  };
};

const DAY_TEMPERATURE = [
  71.2, 71.1, 71, 71, 70.9, 70.9, 71, 70.8, 70.7, 70.7, 70.8, 70.9, 71, 71.2, 71.5, 71.7,
];

const DAY_HUMIDITY = [
  58, 59, 61, 62, 62, 62.5, 62.6, 62.8, 62.7, 62.9, 62.8, 62.6, 62.4, 62.1, 61.9, 61.8,
];

export const fixtureHistory = (now: number): FrameHistory => {
  const series = (values: readonly number[], unit: string) => ({
    unit,
    points: values.map(
      (value, index) =>
        [Math.round((now - (values.length - 1 - index) * 1.5 * HOUR) / 1000), value] as [
          number,
          number,
        ],
    ),
  });

  return {
    'sensor.living_temperature': series(DAY_TEMPERATURE, '°F'),
    'sensor.living_humidity': series(DAY_HUMIDITY, '%'),
    'climate.thermostat': series(DAY_TEMPERATURE, '°F'),
  };
};

export const fixtureSensorRange = (
  now: number,
  days: '7' | '30',
  base = 70,
  unit = '°F',
): FrameSensorHistory => {
  const count = FRAME_SENSOR_RANGES[days].points;
  const step = (Number(days) * 24 * HOUR) / count;
  const start = now - Number(days) * 24 * HOUR;

  return {
    unit,
    points: Array.from({ length: count }, (_, index) => {
      const at = start + index * step;
      const hour = new Date(at).getHours();
      const swing = Math.sin(((hour - 9) / 24) * 2 * Math.PI) * 2;
      const drift = Math.sin(index / 9) * 0.8;

      return [Math.round(at / 1000), Math.round((base + swing + drift) * 10) / 10] as [
        number,
        number,
      ];
    }),
  };
};

export const fixtureMediaQueue = (): FrameMediaQueue => ({
  items: [{ title: 'Towers', artist: 'Bon Iver', duration: 188 }],
});

const packEntities = (
  entities: readonly string[],
  size: (entity: string) => { w: number; h: number },
) => {
  const cards: FrameCard[] = [];

  for (const entity of entities) {
    const placed = [size(entity), defaultCardSize('entity', entity), { w: 2, h: 1 }]
      .map((fits) => ({ fits, spot: findSpot(cards, fits, firstRow(false)) }))
      .find(({ spot }) => spot);

    if (placed?.spot) {
      cards.push({ id: entity, kind: 'entity', entity, ...placed.spot, ...placed.fits });
    }
  }

  return cards;
};

const fixtureHomeLayout = (): FrameLayout => {
  const entities = fixtureHome().entities;

  const wide = new Set(
    entities.filter(({ kind }) => kind === 'climate' || kind === 'media').map(({ id }) => id),
  );

  const cards = packEntities(
    entities.map(({ id }) => id),
    (id) => ({ w: wide.has(id) ? 8 : 4, h: 2 }),
  );

  return {
    ...DEFAULT_FRAME_LAYOUT,
    tabs: DEFAULT_FRAME_LAYOUT.tabs.map((tab) =>
      tab.id === 'home' ? { ...tab, pages: [{ cards }] } : tab,
    ),
  };
};

export const fixtureLayout = (): FrameLayout => ({
  ...DEFAULT_FRAME_LAYOUT,
  tabs: [
    {
      id: 'tab-1',
      title: 'Climate',
      areaChips: true,
      pages: [
        {
          cards: [
            { id: 'dial', kind: 'entity', entity: 'climate.thermostat', x: 0, y: 1, w: 6, h: 9 },
            {
              id: 'temp',
              kind: 'entity',
              entity: 'sensor.living_temperature',
              x: 6,
              y: 1,
              w: 6,
              h: 2,
            },
            { id: 'hum', kind: 'entity', entity: 'sensor.living_humidity', x: 6, y: 3, w: 6, h: 2 },
            {
              id: 'small',
              kind: 'entity',
              entity: 'sensor.living_temperature',
              x: 6,
              y: 5,
              w: 3,
              h: 2,
            },
            { id: 'row', kind: 'entity', entity: 'climate.thermostat', x: 6, y: 7, w: 6, h: 3 },
            {
              id: 'lamp',
              kind: 'entity',
              entity: 'light.kitchen_ceiling',
              x: 12,
              y: 1,
              w: 4,
              h: 5,
            },
            { id: 'now', kind: 'weather-now', x: 12, y: 6, w: 4, h: 4 },
            { id: 'tiny', kind: 'entity', entity: 'climate.thermostat', x: 9, y: 5, w: 3, h: 2 },
          ],
        },
      ],
    },
    {
      id: 'today',
      title: 'Today',
      areaChips: false,
      pages: [
        {
          cards: [
            { id: 'todos', kind: 'todos', x: 0, y: 1, w: 10, h: 9 },
            { id: 'events', kind: 'events', x: 10, y: 1, w: 6, h: 9 },
          ],
        },
      ],
    },
  ],
  idle: [{ id: 'clock', kind: 'clock', x: 11, y: 0, w: 5, h: 2 }],
});

const GIB = 1024 ** 3;
const MIB = 1024 ** 2;

// A minute's reading for the last hour, wobbling about `base`; rounded so Math.sin matches across libm.
const hour = (base: number, swing: number, seed: number) =>
  Array.from({ length: 61 }, (_, index) => {
    const value = Math.max(
      0,
      base + swing * Math.sin(index * 0.35 + seed) + (swing / 2) * Math.sin(index * 1.3 + seed),
    );

    return Math.round(value * 100) / 100;
  });

export type ServerSample = {
  id: string;
  name: string;
  os: string;
  days: number;
  cpu: number;
  memory: [number, number];
  disk: [number, number];
  network: [number, number];
  temperature?: number;
  temperatures?: { name: string; celsius: number }[];
  containers?: number;
  status?: FrameServers['systems'][number]['status'];
};

export const fixtureServer = (
  now: number,
  sample: ServerSample,
  seed: number,
): FrameServers['systems'][number] => {
  const at = Array.from({ length: 61 }, (_, index) => now - (60 - index) * 60_000);
  const [used, total] = sample.memory;

  return {
    id: sample.id,
    name: sample.name,
    status: sample.status ?? 'up',
    uptime: sample.days * 86_400,
    cpu: sample.cpu,
    load: [sample.cpu / 20, sample.cpu / 22, sample.cpu / 25],
    cores: 4,
    memoryPercent: (used / total) * 100,
    memory: { used: used * GIB, total: total * GIB },
    diskPercent: (sample.disk[0] / sample.disk[1]) * 100,
    disk: { used: sample.disk[0] * GIB, total: sample.disk[1] * GIB },
    network: { recv: sample.network[0] * MIB, sent: sample.network[1] * MIB },
    ...(sample.temperature ? { temperature: sample.temperature } : {}),
    ...(sample.temperatures
      ? { temperatures: sample.temperatures, thermal: summarizeTemperatures(sample.temperatures) }
      : {}),
    ...(sample.containers ? { containers: sample.containers } : {}),
    os: sample.os,
    agent: '0.21.1',
    updatedAt: new Date(now).toISOString(),
    history: {
      at,
      cpu: hour(sample.cpu, sample.cpu / 4, seed),
      memory: hour(used * GIB, total * GIB * 0.01, seed + 1),
      recv: hour(sample.network[0] * MIB, sample.network[0] * MIB * 0.4, seed + 2),
      sent: hour(sample.network[1] * MIB, sample.network[1] * MIB * 0.4, seed + 3),
      read: hour(6 * MIB, 3 * MIB, seed + 4),
      write: hour(11 * MIB, 5 * MIB, seed + 5),
      ...(sample.temperature ? { temperature: hour(sample.temperature, 4, seed + 6) } : {}),
    },
  };
};

const fixtureServers = (now = Date.now()): FrameServers => ({
  connected: true,
  systems: (
    [
      {
        id: 'glados',
        name: 'GLaDOS',
        os: 'Proxmox VE 9.0',
        days: 41,
        cpu: 18,
        memory: [58.6, 96],
        disk: [900, 1900],
        network: [2.1, 0.6],
        temperature: 52,
      },
      {
        id: 'atlas',
        name: 'atlas',
        os: 'Ubuntu 24.04.3 LTS',
        days: 12,
        cpu: 34,
        memory: [11.5, 16],
        disk: [205, 254],
        network: [1.4, 0.9],
        containers: 23,
      },
      {
        id: 'pbody',
        name: 'pbody',
        os: 'Ubuntu 24.04.3 LTS',
        days: 12,
        cpu: 22,
        memory: [4.6, 8],
        disk: [49, 126],
        network: [0.4, 0.3],
        containers: 14,
      },
      {
        id: 'wheatley',
        name: 'Wheatley',
        os: 'Debian GNU/Linux 13',
        days: 63,
        cpu: 9,
        memory: [1.7, 3.8],
        disk: [61, 117],
        network: [0.2, 0.1],
        temperature: 48,
        temperatures: [
          { name: 'cpu_thermal', celsius: 48.2 },
          { name: 'rp1_adc', celsius: 42.1 },
        ],
        containers: 16,
      },
      {
        id: 'corezero',
        name: 'Core-Zero',
        os: 'Debian GNU/Linux 13',
        days: 63,
        cpu: 6,
        memory: [0.3, 0.42],
        disk: [27.2, 29],
        network: [0.02, 0.01],
        temperature: 41,
        containers: 4,
        status: 'down',
      },
    ] satisfies ServerSample[]
  ).map((sample, seed) => fixtureServer(now, sample, seed)),
  containers: [
    ['immich-machine-learning', 'atlas', 22],
    ['homeassistant', 'pbody', 9],
    ['immich-server', 'atlas', 7],
    ['zigbee2mqtt', 'Wheatley', 4],
    ['paperless', 'atlas', 3],
    ['open-webui', 'atlas', 2],
    ['pihole', 'Core-Zero', 2],
    ['mosquitto', 'pbody', 0.6],
  ].map(([name, system, cpu]) => ({
    name: String(name),
    system: String(system),
    cpu: Number(cpu),
    memory: 512 * MIB,
    recv: 40_000,
    sent: 20_000,
  })),
});

export const fixtureSections = (now = Date.now(), timeZone?: string) => ({
  layout: fixtureHomeLayout(),
  today: fixtureToday(now, timeZone),
  home: fixtureHome(),
  voice: fixtureVoice(),
  photos: fixturePhotos(),
  // Equal hours mean no night, so a test at any hour sees the photos; a night test sets its own.
  night: { start: '00:00', end: '00:00' },
  brightness: { ...FRAME_BRIGHTNESS_DEFAULT },
  weather: fixtureWeather(now, '°F', timeZone),
  history: fixtureHistory(now),
  servers: fixtureServers(now),
});

export const fixtureVacuumMap = (): FrameVacuumMap => ({
  version: 'map-1',
  width: 40,
  height: 23,
  rows: [
    '40#',
    ...Array.from({ length: 10 }, () => '1#18a20b1#'),
    '40#',
    ...Array.from({ length: 10 }, () => '1#24c14d1#'),
    '40#',
  ],
  rooms: [
    { letter: 'a', name: 'Kitchen', area: 'kitchen', x: 9, y: 5 },
    { letter: 'b', name: 'Living Room', area: 'living', x: 28, y: 5 },
    { letter: 'c', name: 'Office', area: 'office', x: 13, y: 16 },
    { letter: 'd', name: 'Hall', x: 32, y: 16 },
  ],
  robot: { x: 30, y: 8 },
  zones: true,
});

export const fixtureVacuumUpkeep = (now = Date.now()): FrameVacuumUpkeep => ({
  parts: [
    {
      id: 'sensor.scooter_main_brush_time_left',
      name: 'Main brush',
      kind: 'brush',
      hours: 212,
      percent: 71,
    },
    {
      id: 'sensor.scooter_side_brush_time_left',
      name: 'Side brush',
      kind: 'brush',
      hours: 98,
      percent: 49,
    },
    {
      id: 'sensor.scooter_filter_time_left',
      name: 'Filter',
      kind: 'filter',
      hours: 64,
      percent: 43,
    },
    {
      id: 'sensor.scooter_sensor_time_left',
      name: 'Sensors',
      kind: 'sensor',
      hours: 3.9,
      percent: 13,
    },
  ],
  dock: [
    {
      id: 'binary_sensor.scooter_water_box_attached',
      name: 'Water tank',
      on: true,
      problem: false,
    },
    { id: 'binary_sensor.scooter_mop_attached', name: 'Mop', on: true, problem: false },
    {
      id: 'binary_sensor.scooter_water_shortage',
      name: 'Water shortage',
      on: false,
      problem: true,
    },
  ],
  errors: [],
  quiet: { id: 'switch.scooter_do_not_disturb', on: true, from: '22:00', to: '08:00' },
  volume: { id: 'number.scooter_volume', value: 60, min: 0, max: 100, step: 1 },
  totals: { cleans: 212, hours: 187, area: 6240, areaUnit: 'm²' },
  cleans: [
    { at: new Date(now - 3 * 3_600_000).toISOString(), minutes: 46 },
    { at: new Date(now - 50 * 3_600_000).toISOString(), minutes: 18 },
    { at: new Date(now - 100 * 3_600_000).toISOString(), minutes: 92 },
  ],
});

export const fixtureCameraToday = (now = Date.now()): FrameCameraToday => ({
  events: [
    { kind: 'motion', at: new Date(now - 20 * 60_000).toISOString() },
    { kind: 'ring', at: new Date(now - 2 * 3_600_000).toISOString() },
    { kind: 'motion', at: new Date(now - 3 * 3_600_000).toISOString() },
  ],
});

export const fixtureCalendar = (now = Date.now(), timeZone?: string): FrameCalendar => {
  const today = day(now, 0, timeZone);

  return {
    start: day(now, -3, timeZone),
    end: day(now, 39, timeZone),
    timeZone: timeZone ?? 'UTC',
    today,
    label: 'This month',
    anchors: { start: today, end: day(now, 1, timeZone) },
    showsToday: true,
    kindColors: {
      event: '#61afef',
      home: '#d19a66',
      google: '#d471a4',
      todo: '#e5c07b',
      snoozed: '#c678dd',
      run: '#4ec9b0',
    },
    calendars: [
      { key: 'pi', source: 'pi', name: 'Visor', color: '#61afef', icon: 'calendar' },
      {
        key: 'home-assistant:calendar.garbage',
        source: 'home-assistant',
        name: 'Garbage',
        color: '#98c379',
        icon: 'trash',
      },
      {
        key: 'google:family@group.calendar.google.com',
        source: 'google',
        name: 'Family',
        color: '#d19a66',
        icon: 'users',
      },
    ],
    schedules: [{ id: 'cron-sync', name: 'Sync check', schedule: 'Every 2 hours', enabled: true }],
    items: [
      {
        id: `ha:trash:${today}`,
        kind: 'home',
        title: 'Bins out',
        day: today,
        allDay: true,
        color: '#98c379',
        icon: 'trash',
        calendarKey: 'home-assistant:calendar.garbage',
        calendar: 'Garbage',
        reminder: 'Off',
        reminderLabel: 'No reminder',
        reminderOff: true,
      },
      {
        id: `google:dentist:${today}`,
        kind: 'google',
        title: 'Dentist',
        day: today,
        start: at(now, 4),
        end: at(now, 5),
        chipTime: chipTime(at(now, 4), false, timeZone ?? 'UTC'),
        color: '#d19a66',
        icon: 'users',
        calendarKey: 'google:family@group.calendar.google.com',
        calendar: 'Family',
        location: 'Maple Dental, 12 Main St',
        notes: 'Bring the insurance card.',
        reminder: '30m',
        reminderLabel: '30 min before',
      },
      {
        id: 'todo:plumber',
        kind: 'todo',
        title: 'Call the plumber',
        day: today,
        start: at(now, 1),
        color: '#e5c07b',
        todo: {
          id: 'plumber',
          due: today,
          overdue: false,
          done: false,
          notes: 'Ask about Thursday morning.',
          repeats: true,
          links: [{ kind: 'chat', label: 'Porch lights at sunset', chat: FIXTURE_CHAT }],
        },
      },
      {
        id: 'snoozed:chat-1',
        kind: 'snoozed',
        title: 'Review release notes',
        day: day(now, 1, timeZone),
        start: at(now, 26),
        color: '#c678dd',
        chat: { key: FIXTURE_CHAT, readable: true },
      },
      {
        id: `run:cron-sync:${day(now, 1, timeZone)}`,
        kind: 'run',
        title: 'Sync check',
        day: day(now, 1, timeZone),
        start: at(now, 24),
        color: '#4ec9b0',
        cron: {
          id: 'cron-sync',
          schedule: 'Every 2 hours',
          timeZone: 'UTC',
          nextRun: at(now, 24),
          runsLabel: 'Every 2 hours, 6 runs',
          runTimes: [at(now, 24), at(now, 26), at(now, 28), at(now, 30), at(now, 32), at(now, 34)],
        },
      },
    ],
    errors: [],
  };
};
