import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import eyePixelCases from '@visor/brand/dither/eye-pixels.fixtures.json';
import { MASCOT_PARTS, toneColor } from '@visor/brand/mascot';
import { MASCOT_LAYERS, MASCOT_SIZE } from '@visor/brand/mascot-mark';
import type { MascotLayer } from '@visor/brand/mascot-mark';
import { BREATH_EVERY, TALK_EYE } from '@visor/brand/talk-eye';
import talkEyeCases from '@visor/brand/talk-eye/talk-eye.fixtures.json';
import { cardPixels, DIAL_PLAN_CASES } from '@visor/frame-shared/devices/dial';
import { DIAL_TEXT_CASES } from '@visor/frame-shared/devices/dial-text';
import {
  FRAME_CLIMATE_CASES,
  FRAME_HUMANIZE_CASES,
  FRAME_STATE_TEXT_CASES,
} from '@visor/frame-shared/devices/entity-text';
import {
  FRAME_DUE_CASES,
  FRAME_DURATION_CASES,
  FRAME_READING_CASES,
  FRAME_TIME_CASES,
} from '@visor/frame-shared/devices/format';
import {
  FRAME_LIGHT_CASES,
  FRAME_LIGHT_STEP_CASES,
  FRAME_LIGHT_STEP_RULES,
  FRAME_WHITES,
} from '@visor/frame-shared/devices/lights';
import { FRAME_ICON_NAMES } from '@visor/frame-shared/icons/icon-names';
import { FRAME_ICONS } from '@visor/frame-shared/icons/icons';
import type { FrameIconElement } from '@visor/frame-shared/icons/icons';
import {
  CHIPS_CELL,
  FRAME_DIAL_RANGES,
  FRAME_SIZE_CASES,
  FRAME_TIMELINE_HIT_CASES,
} from '@visor/frame-shared/layout/cards';
import { FRAME_CENTER_CASES, FRAME_PACK_CASES } from '@visor/frame-shared/layout/layout';
import type { PackBox } from '@visor/frame-shared/layout/layout';
import { FRAME_WEATHER_COLORS } from '@visor/frame-shared/weather/colors';
import {
  FRAME_CONDITIONS,
  FRAME_OTHER_CONDITION,
  FRAME_SUN_CASES,
} from '@visor/frame-shared/weather/conditions';
import type { FrameConditionLook } from '@visor/frame-shared/weather/conditions';
import {
  FRAME_WEATHER_GLYPH_PARTS,
  FRAME_WEATHER_GLYPHS,
} from '@visor/frame-shared/weather/glyphs';
import {
  FRAME_BACKDROP_ART,
  FRAME_BACKDROP_SIZE,
  FRAME_BACKDROPS,
  FRAME_NIGHT_BACKDROPS,
} from '@visor/frame-shared/weather/weather';
import { FRAME_AUTHORITIES_MAX, FRAME_KEYS_MAX } from '@visor/frame-shared/wire/authorities';
import { FRAME_CALENDAR_KINDS, FRAME_CALENDAR_VIEWS } from '@visor/frame-shared/wire/calendar';
import {
  FRAME_CAMERA_ENTITY_MAX,
  FRAME_CAMERA_ENTITY_PATTERN,
  FRAME_RING_EVENT,
} from '@visor/frame-shared/wire/camera';
import {
  DEFAULT_FRAME_LAYOUT,
  FRAME_ALARM_CODE_MAX,
  FRAME_ALBUMS_MAX,
  FRAME_API_PATH,
  FRAME_APP_HEADER,
  FRAME_BRIGHTNESS_DEFAULT,
  FRAME_BRIGHTNESS_RANGE,
  FRAME_CA_HEADER,
  FRAME_CHAT,
  FRAME_COOKIE,
  FRAME_FIT_CASES,
  FRAME_GATES,
  FRAME_GRID,
  FRAME_HOME_SETTLE_MS,
  FRAME_IDLE_AFTER,
  FRAME_IDLE_AFTER_DEFAULT,
  FRAME_IDLE_KINDS,
  FRAME_LIGHT_STEPS,
  FRAME_LIMITS,
  FRAME_LINK_TITLE_MAX,
  FRAME_MEDIA_REPEATS,
  FRAME_NIGHT_CASES,
  FRAME_NIGHT_OFFSET_CASES,
  FRAME_NOTICE_MS,
  FRAME_PAGE_CARDS_MAX,
  FRAME_PAGE_PATH,
  FRAME_PAGES_MAX,
  FRAME_PANEL,
  FRAME_PHOTO_FIT,
  FRAME_PHOTO_FOCUS,
  FRAME_PHOTO_ORDERS,
  FRAME_PHOTO_SECONDS,
  FRAME_RECENT_PHOTOS,
  FRAME_RECENT_PHOTOS_NAME,
  FRAME_REVEAL_WORDS,
  FRAME_ROUTES,
  FRAME_SCALES,
  FRAME_SERVERS_EVENT,
  FRAME_SETUP,
  FRAME_SETUP_VERSION,
  FRAME_SLIDESHOW,
  FRAME_STREAM,
  FRAME_TABS_MAX,
  FRAME_TITLE_MAX,
  FrameCardKindSchema,
  FrameEntityKindSchema,
  FrameEventNames,
  FramePhotoSourceSchema,
  FrameSetupSchema,
  FrameVoiceSchema,
} from '@visor/frame-shared/wire/frame';
import type { FrameCard } from '@visor/frame-shared/wire/frame';
import {
  FRAME_APK_MAX_BYTES,
  FRAME_APP_PACKAGE,
  FRAME_BUILD_HEADER,
  FRAME_SIGNER_HEADER,
  FRAME_UPDATE_EVENT,
  FRAME_UPDATE_REASON_MAX,
  FRAME_VERSION_CODE_MAX,
  FRAME_VERSION_NAME_MAX,
  FrameUpdateReportSchema,
} from '@visor/frame-shared/wire/update';
import { lucideIcon } from '@visor/frame/build/lucide.ts';
import { colorTokens } from '@visor/frame/build/tokens.ts';
import { FRAME_CAMERA_EVENT_CASES } from '@visor/frame/src/camera/ring.ts';
import {
  FRAME_COVER_POSITIONS,
  FRAME_COVER_TILTS,
  FRAME_TILT_CASES,
} from '@visor/frame/src/home/covers.ts';
import {
  COVER_WORDS_CASES,
  DEVICE_VIEW_CASES,
  FAN_STATUS_CASES,
  POSITION_TEXT_CASES,
  SPEEDS_FIT_CASES,
} from '@visor/frame/src/home/device-cases.ts';
import type { DeviceCase } from '@visor/frame/src/home/device-cases.ts';
import { FRAME_FAN_SPEED_CASES } from '@visor/frame/src/home/fans.ts';
import {
  GROUP_CALL_CASES,
  MEDIA_LINE_CASES,
  MEDIA_POSITION_CASES,
  PLAY_ON_CASES,
  TRACK_TIME_CASES,
} from '@visor/frame/src/home/media-cases.ts';
import {
  FRAME_SENSOR_SCALE_CASES,
  FRAME_SENSOR_THRESHOLDS,
} from '@visor/frame/src/home/sensor-graph.ts';
import {
  FRAME_UPKEEP_FACT_CASES,
  FRAME_UPKEEP_PART_CASES,
  FRAME_UPKEEP_TEXT_CASES,
  FRAME_VACUUM_OPTION_CASES,
  FRAME_VACUUM_SHOWN_OPTIONS_CASES,
  FRAME_VACUUM_STATUS_CASES,
} from '@visor/frame/src/home/vacuum-text.ts';
import { FRAME_SHUFFLE_CASES } from '@visor/frame/src/idle/shuffle.ts';
import { DERIVED_CASES } from '@visor/frame/src/theme/derived-cases.ts';
import { MARKDOWN_CASES, MARKDOWN_STRESS } from '@visor/frame/src/today/markdown-cases.ts';
import { QR_CASES, QR_SPEC } from '@visor/frame/src/today/qr-cases.ts';
import { FRAME_COPY, FRAME_VOICE_LABELS } from '@visor/frame/src/ui/copy.ts';
import { FRAME_FILLED_GLYPHS, FRAME_GLYPHS } from '@visor/frame/src/ui/glyphs.ts';
import {
  FRAME_COMPASS_CASES,
  FRAME_MEASURE_CASES,
  FRAME_RAIN_CASES,
  FRAME_UV_CASES,
  FRAME_WEEK_CASES,
  FRAME_WIND_CASES,
} from '@visor/frame/src/weather/hours.ts';
import { BYTE_UNITS } from '@visor/shared/bytes';
import type { CalendarIcon } from '@visor/shared/calendar/calendar-sources';
import { NICE_BYTE_STEPS, SERVER_TEMP_STOPS } from '@visor/shared/integrations/beszel-format';
import beszelFormatCases from '@visor/shared/integrations/beszel-format.fixtures.json';
import {
  DISK_FULL_PERCENT,
  DISK_WARN_PERCENT,
  TEMP_GROUP_THRESHOLD,
  TEMP_HOT_C,
  TEMP_WARN_C,
} from '@visor/shared/integrations/beszel-system';
import { PEM_MAX } from '@visor/shared/sharing/certificates';

const out = process.argv[2];

if (!out) throw new Error('Usage: bun tools/generate.ts <output directory>');

const TONES = MASCOT_LAYERS.map(({ tone }) => tone);
const ACCENT = 'accent';
const RUN = /M(\d+) (\d+)h(\d+)/g;

const grid = (layers: readonly MascotLayer[]) => {
  const rows = Array.from({ length: MASCOT_SIZE }, () => Array<string>(MASCOT_SIZE).fill('.'));

  for (const { tone, d } of layers) {
    const index = TONES.indexOf(tone);

    for (const [, x, y, width] of d.matchAll(RUN)) {
      for (let step = 0; step < Number(width); step++) {
        const row = rows[Number(y)];

        if (row) row[Number(x) + step] = String.fromCharCode(97 + index);
      }
    }
  }

  return rows.map((row) => row.join('')).join('');
};

const kotlinString = (value: string) => JSON.stringify(value).replaceAll('$', String.raw`\$`);

const kotlinDouble = (value: number) => (Number.isInteger(value) ? `${value}.0` : `${value}`);

const mascot = `// Generated by tools/generate.ts from @visor/brand. Don't edit.
package com.visor.frame.generated

/** The mascot's layers, one character per pixel of the 64 by 64 mark: a tone's letter, or a dot. */
object MascotPixels {
  const val SIZE = ${MASCOT_SIZE}

  /** Each tone's color, null where the theme's accent goes. */
  val INKS = listOf(${TONES.map((tone) => toneColor(tone, ACCENT))
    .map((color) => (color === ACCENT ? 'null' : kotlinString(color)))
    .join(', ')})

  const val BODY = ${kotlinString(grid(MASCOT_PARTS.body))}
  const val LENS = ${kotlinString(grid([{ tone: 'void', d: MASCOT_PARTS.lens }]))}
  const val PUPIL = ${kotlinString(grid(MASCOT_PARTS.pupil))}
  const val GLINT = ${kotlinString(grid(MASCOT_PARTS.glint))}
}
`;

const talkEye = `// Generated by tools/generate.ts from @visor/brand's talk-eye. Don't edit.
package com.visor.frame.generated

object FrameTalkEye {
  class Phase(val glance: Double, val scan: Double, val glow: Double, val voice: Double)

${Object.entries(TALK_EYE.phases)
  .map(
    ([name, { glance, scan, glow, voice }]) =>
      `  val ${name.toUpperCase()} = Phase(${[glance, scan, glow, voice].map(kotlinDouble).join(', ')})`,
  )
  .join('\n')}
  const val EASE = ${kotlinDouble(TALK_EYE.ease)}
  const val SETTLED = ${kotlinDouble(TALK_EYE.settled)}
  const val SCAN_EVERY = ${kotlinDouble(TALK_EYE.scanEvery)}
  const val RISE = ${kotlinDouble(TALK_EYE.rise)}
  const val FALL = ${kotlinDouble(TALK_EYE.fall)}
  const val CROWD = ${kotlinDouble(TALK_EYE.dots.crowd)}
  const val BASE = ${kotlinDouble(TALK_EYE.dots.base)}
  const val FADE = ${kotlinDouble(TALK_EYE.dots.fade)}
  const val LISTENING_BREATH = ${kotlinDouble(BREATH_EVERY.listening)}
  const val SPEAKING_BREATH = ${kotlinDouble(BREATH_EVERY.speaking)}

  class StepCase(val phase: Phase, val level: Double, val frames: Int, val x: Double, val y: Double, val lid: Double, val glow: Double)

  class DotCase(val at: Int, val needs: Double, val strength: Double, val quiet: Double, val loud: Double)

  class EyeCase(val cells: Int, val x: Double, val y: Double, val t: Double, val dots: String)

  const val START = ${kotlinDouble(talkEyeCases.start)}
  const val FPS = ${kotlinDouble(talkEyeCases.fps)}
  const val DOT_CELLS = ${talkEyeCases.dots.cells}
  const val DOT_RADIUS = ${kotlinDouble(talkEyeCases.dots.radius)}
  const val DOT_REACH = ${kotlinDouble(talkEyeCases.dots.reach)}
  const val DOT_COUNT = ${talkEyeCases.dots.count}
  const val DOT_EVERY = ${talkEyeCases.dots.every}

  val STEP_CASES: List<StepCase> = listOf(
${talkEyeCases.steps
  .map(
    ({ phase, level, frames, x, y, lid, glow }) =>
      `    StepCase(${phase.toUpperCase()}, ${kotlinDouble(level)}, ${frames}, ${[x, y, lid, glow].map(kotlinDouble).join(', ')}),`,
  )
  .join('\n')}
  )

  val DOT_CASES: List<DotCase> = listOf(
${talkEyeCases.dots.shown
  .map(
    ({ x, y, needs, strength, quiet, loud }) =>
      `    DotCase(${y * talkEyeCases.dots.cells + x}, ${[needs, strength, quiet, loud].map(kotlinDouble).join(', ')}),`,
  )
  .join('\n')}
  )

  val EYE_CASES: List<EyeCase> = listOf(
${eyePixelCases
  .map(
    ({ cells, x, y, t, rows }) =>
      `    EyeCase(${cells}, ${[x, y, t].map(kotlinDouble).join(', ')}, ${kotlinString(rows.join(''))}),`,
  )
  .join('\n')}
  )
}
`;

const kotlinMap = (entries: Readonly<Record<string, string>>) =>
  `mapOf(${Object.entries(entries)
    .map(([name, value]) => `${kotlinString(name)} to ${kotlinString(value)}`)
    .join(', ')})`;

const tokens = `// Generated by tools/generate.ts from the design system's tokens.json and the web frame's theme/derived-cases.ts. Don't edit.
package com.visor.frame.generated

object DefaultTokens {
  val COLORS: Map<String, String> = mapOf(
${[...colorTokens()].map(([name, value]) => `    ${kotlinString(name)} to ${kotlinString(value)},`).join('\n')}
  )

  class DerivedCase(val name: String, val colors: Map<String, String>, val shows: Map<String, String>)

  val DERIVED_CASES: List<DerivedCase> = listOf(
${DERIVED_CASES.map(({ name, colors, shows }) => `    DerivedCase(${kotlinString(name)}, ${kotlinMap(colors)}, ${kotlinMap(shows)}),`).join('\n')}
  )
}
`;

const number = (value: string | undefined, fallback = 0) => {
  const parsed = Number(value);

  if (value !== undefined && !Number.isFinite(parsed)) throw new Error(`Not a number: ${value}`);

  return value === undefined ? fallback : parsed;
};

const pathOf = ([tag, a]: FrameIconElement): string => {
  if (tag === 'path') return a.d ?? '';

  if (tag === 'circle' || tag === 'ellipse') {
    const [cx, cy] = [number(a.cx), number(a.cy)];
    const [rx, ry] = tag === 'circle' ? [number(a.r), number(a.r)] : [number(a.rx), number(a.ry)];

    return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;
  }

  if (tag === 'rect') {
    const [x, y, w, h] = [number(a.x), number(a.y), number(a.width), number(a.height)];
    const r = Math.min(number(a.rx, number(a.ry)), w / 2, h / 2);

    if (r === 0) return `M${x} ${y}h${w}v${h}h${-w}Z`;

    return (
      `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}` +
      `h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}Z`
    );
  }

  if (tag === 'line') return `M${a.x1} ${a.y1}L${a.x2} ${a.y2}`;

  if (tag === 'polyline' || tag === 'polygon') {
    const points = (a.points ?? '').trim().split(/[\s,]+/);

    const pairs = points.flatMap((_, index) =>
      index % 2 === 0 ? [`${points[index]} ${points[index + 1]}`] : [],
    );

    return `M${pairs.join('L')}${tag === 'polygon' ? 'Z' : ''}`;
  }

  throw new Error(`An icon has a ${tag}, which the frame doesn't draw.`);
};

const argb = (color: string) => {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  const rgba = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(color);

  const channels = hex
    ? [255, ...[0, 2, 4].map((at) => Number.parseInt(hex[1]?.slice(at, at + 2) ?? '0', 16))]
    : rgba
      ? [Math.round(Number(rgba[4]) * 255), Number(rgba[1]), Number(rgba[2]), Number(rgba[3])]
      : undefined;

  if (!channels) throw new Error(`The frame can't read the color ${color}.`);

  return `0x${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}.toInt()`;
};

const kotlinCondition = ({ label, icon, tone, backdrop }: FrameConditionLook) =>
  `Condition(${[label, icon, tone, backdrop].map(kotlinString).join(', ')})`;

const icons = `// Generated by tools/generate.ts from @visor/frame-shared/icons/icons. Don't edit.
package com.visor.frame.generated

/**
 * The icons the owner may give a tab or a card, by name: Lucide's (lucide.dev, ISC License; some
 * from Feather, MIT License) on a 24 by 24 grid as path data, stroked 2 px with round ends.
 */
object FrameIcons {
  val SHAPES: Map<String, List<String>> = mapOf(
${FRAME_ICON_NAMES.map((name) => `    ${kotlinString(name)} to listOf(${FRAME_ICONS[name].node.map((element) => kotlinString(pathOf(element))).join(', ')}),`).join('\n')}
  )
}
`;

const shape = ([tag, a]: FrameIconElement) =>
  `Shape(${kotlinString(pathOf([tag, a]))}, ${a.fill ? argb(a.fill) : 'null'}, ${a.stroke ? argb(a.stroke) : 'null'}, ${number(a['stroke-width'])}f)`;

const weather = `// Generated by tools/generate.ts from @visor/frame-shared's weather. Don't edit.
package com.visor.frame.generated

object FrameWeather {
  class Shape(val d: String, val fill: Int?, val stroke: Int?, val strokeWidth: Float)

  class Art(val sky: Int, val shapes: List<Shape>)

  const val WIDTH = ${FRAME_BACKDROP_SIZE.width}f
  const val HEIGHT = ${FRAME_BACKDROP_SIZE.height}f
  const val ART_LEFT = ${FRAME_BACKDROP_SIZE.artLeft}f

${Object.entries(FRAME_WEATHER_COLORS)
  .map(([tone, color]) => `  val ${tone.toUpperCase()} = ${argb(color)}`)
  .join('\n')}

  val COLORS: Map<String, Int> = mapOf(
${Object.keys(FRAME_WEATHER_COLORS)
  .map((tone) => `    ${kotlinString(tone)} to ${tone.toUpperCase()},`)
  .join('\n')}
  )

  class Condition(val label: String, val icon: String, val tone: String, val backdrop: String)

  val CONDITIONS: Map<String, Condition> = mapOf(
${Object.entries(FRAME_CONDITIONS)
  .map(([name, condition]) => `    ${kotlinString(name)} to ${kotlinCondition(condition)},`)
  .join('\n')}
  )

  val OTHER = ${kotlinCondition(FRAME_OTHER_CONDITION)}

  fun condition(name: String) = CONDITIONS[name] ?: OTHER

  val NIGHT: Map<String, String> = mapOf(${Object.entries(FRAME_NIGHT_BACKDROPS)
    .map(([day, night]) => `${kotlinString(day)} to ${kotlinString(night ?? day)}`)
    .join(', ')})

  class SunCase(val name: String, val sunrise: Long, val sunset: Long, val now: Long, val down: Boolean)

  val SUN_CASES: List<SunCase> = listOf(
${FRAME_SUN_CASES.map(
  ({ name, sunrise, sunset, now, down }) =>
    `    SunCase(${kotlinString(name)}, ${sunrise}L, ${sunset}L, ${now}L, ${down}),`,
).join('\n')}
  )

  class RainHour(val at: Long, val precipitation: Double?)

  class RainCase(val name: String, val now: Long, val hours: List<RainHour>, val shows: String?)

  /** Says each hour as its epoch milliseconds, so a test says the hour with Long.toString. */
  val RAIN_CASES: List<RainCase> = listOf(
${FRAME_RAIN_CASES.map(({ name, now, hours, likely }) => {
  const shows =
    likely === undefined
      ? 'null'
      : kotlinString(
          likely === 'now' ? 'Rain likely now' : `Rain likely from ${Date.parse(likely)}`,
        );

  const list = hours
    .map(
      ({ at, precipitation }) =>
        `RainHour(${Date.parse(at)}L, ${precipitation === undefined ? 'null' : kotlinDouble(precipitation)})`,
    )
    .join(', ');

  return `    RainCase(${kotlinString(name)}, ${Date.parse(now)}L, listOf(${list}), ${shows}),`;
}).join('\n')}
  )

  val COMPASS_CASES: List<Pair<Double, String>> = listOf(${FRAME_COMPASS_CASES.map(([bearing, shows]) => `${kotlinDouble(bearing)} to ${kotlinString(shows)}`).join(', ')})

  class WindCase(val speed: Double?, val unit: String?, val bearing: Double?, val shows: String?)

  val WIND_CASES: List<WindCase> = listOf(
${FRAME_WIND_CASES.map(
  ({ windSpeed, windUnit, windBearing, shows }) =>
    `    WindCase(${[
      windSpeed === undefined ? 'null' : kotlinDouble(windSpeed),
      windUnit === undefined ? 'null' : kotlinString(windUnit),
      windBearing === undefined ? 'null' : kotlinDouble(windBearing),
      shows === undefined ? 'null' : kotlinString(shows),
    ].join(', ')}),`,
).join('\n')}
  )

  val UV_CASES: List<Pair<Double, String>> = listOf(${FRAME_UV_CASES.map(([uv, shows]) => `${kotlinDouble(uv)} to ${kotlinString(shows)}`).join(', ')})

  class MeasureCase(val value: Double, val unit: String?, val shows: String)

  val MEASURE_CASES: List<MeasureCase> = listOf(
${FRAME_MEASURE_CASES.map(
  ({ value, unit, shows }) =>
    `    MeasureCase(${kotlinDouble(value)}, ${unit === undefined ? 'null' : kotlinString(unit)}, ${kotlinString(shows)}),`,
).join('\n')}
  )

  class WeekDay(val high: Double, val low: Double?)

  class WeekCase(
    val name: String,
    val days: List<WeekDay>,
    val current: Double?,
    val range: Pair<Double, Double>?,
    val rows: List<Pair<Double, Double>>,
    val now: Double?,
  )

  val WEEK_CASES: List<WeekCase> = listOf(
${FRAME_WEEK_CASES.map(({ name, days, current, shows }) => {
  const pair = ([first, second]: readonly [number, number]) =>
    `${kotlinDouble(first)} to ${kotlinDouble(second)}`;

  return `    WeekCase(${[
    kotlinString(name),
    `listOf(${days.map(({ high, low }) => `WeekDay(${kotlinDouble(high)}, ${low === undefined ? 'null' : kotlinDouble(low)})`).join(', ')})`,
    current === undefined ? 'null' : kotlinDouble(current),
    shows ? pair(shows.range) : 'null',
    `listOf(${(shows?.rows ?? []).map(pair).join(', ')})`,
    shows?.now === undefined ? 'null' : kotlinDouble(shows.now),
  ].join(', ')}),`;
}).join('\n')}
  )

  val ART: Map<String, Art> = mapOf(
${FRAME_BACKDROPS.map((backdrop) => `    ${kotlinString(backdrop)} to Art(${argb(FRAME_BACKDROP_ART[backdrop].sky)}, listOf(\n${FRAME_BACKDROP_ART[backdrop].shapes.map((element) => `      ${shape(element)},`).join('\n')}\n    )),`).join('\n')}
  )
}
`;

const box = ({ id, x, y, w, h }: PackBox) => `Box(${kotlinString(id)}, ${x}, ${y}, ${w}, ${h})`;

const kotlinStrings = (values: readonly string[]) =>
  `listOf(${values.map(kotlinString).join(', ')})`;

const card = ({ id, kind, entity, x, y, w, h }: FrameCard) =>
  `Card(${kotlinString(id)}, ${kotlinString(kind)}, ${entity === undefined ? 'null' : kotlinString(entity)}, ${x}, ${y}, ${w}, ${h})`;

const cards = (list: readonly FrameCard[]) => `listOf(${list.map(card).join(', ')})`;

const layout = `// Generated by tools/generate.ts from @visor/frame-shared/wire/frame, layout/cards and layout/layout, and the web frame's idle/shuffle.ts. Don't edit.
package com.visor.frame.generated

import com.visor.frame.data.Card
import com.visor.frame.data.TabLayout

object FrameLayoutContract {
  const val COLUMNS = ${FRAME_GRID.columns}
  const val ROWS = ${FRAME_GRID.rows}
  const val CELL = ${FRAME_GRID.cell}

  val KINDS: List<String> = ${kotlinStrings(FrameCardKindSchema.options)}

  val IDLE_KINDS: List<String> = ${kotlinStrings(FRAME_IDLE_KINDS)}

  val SCALES: Map<String, Float> = mapOf(${Object.entries(FRAME_SCALES)
    .map(([name, scale]) => `${kotlinString(name)} to ${scale}f`)
    .join(', ')})

  val IDLE_AFTER: List<Int> = listOf(${FRAME_IDLE_AFTER.join(', ')})
  const val IDLE_AFTER_DEFAULT = ${FRAME_IDLE_AFTER_DEFAULT}

  class NightCase(val name: String, val start: String, val end: String, val minute: Int, val dark: Boolean)

  val NIGHT_CASES: List<NightCase> = listOf(
${FRAME_NIGHT_CASES.map(
  ({ name, night, minute, dark }) =>
    `    NightCase(${kotlinString(name)}, ${kotlinString(night.start)}, ${kotlinString(night.end)}, ${minute}, ${dark}),`,
).join('\n')}
  )

  class NightOffsetCase(val year: Int, val month: Int, val day: Int, val x: Int, val y: Int)

  val NIGHT_OFFSET_CASES: List<NightOffsetCase> = listOf(
${FRAME_NIGHT_OFFSET_CASES.map(({ year, month, day, x, y }) => `    NightOffsetCase(${year}, ${month}, ${day}, ${x}, ${y}),`).join('\n')}
  )

  const val BRIGHTNESS_NIGHT_DEFAULT = ${FRAME_BRIGHTNESS_DEFAULT.night}

  val BRIGHTNESS_DAY = ${FRAME_BRIGHTNESS_RANGE.day.min}..${FRAME_BRIGHTNESS_RANGE.day.max}
  val BRIGHTNESS_NIGHT = ${FRAME_BRIGHTNESS_RANGE.night.min}..${FRAME_BRIGHTNESS_RANGE.night.max}
  const val BRIGHTNESS_DAY_START = ${FRAME_BRIGHTNESS_RANGE.day.start}

  const val RECENT_PHOTOS = ${FRAME_RECENT_PHOTOS}
  const val ALBUMS_MAX = ${FRAME_ALBUMS_MAX}

  const val RECENT_PHOTOS_NAME = ${kotlinString(FRAME_RECENT_PHOTOS_NAME)}
  val PHOTO_ORDERS: List<Pair<String, String>> = listOf(${FRAME_PHOTO_ORDERS.map(({ id, label }) => `${kotlinString(id)} to ${kotlinString(label)}`).join(', ')})

  const val PHOTO_FOCUS_X = ${FRAME_PHOTO_FOCUS[0]}f
  const val PHOTO_FOCUS_Y = ${FRAME_PHOTO_FOCUS[1]}f
  const val PHOTO_CROP_LIMIT = ${FRAME_PHOTO_FIT.cropLimit}f
  const val PHOTO_PAIR_GAP = ${FRAME_PHOTO_FIT.pairGap}

  class FitCase(val name: String, val width: Int, val height: Int, val boxWidth: Int, val boxHeight: Int, val covers: Boolean)

  val FIT_CASES: List<FitCase> = listOf(
${FRAME_FIT_CASES.map(
  ({ name, photo, box, covers }) =>
    `    FitCase(${kotlinString(name)}, ${photo.width}, ${photo.height}, ${box.width}, ${box.height}, ${covers}),`,
).join('\n')}
  )

  val LIGHT_STEPS: List<Int> = listOf(${FRAME_LIGHT_STEPS.join(', ')})

  const val PAGES_MAX = ${FRAME_PAGES_MAX}

  const val PAGE_CARDS_MAX = ${FRAME_PAGE_CARDS_MAX}
  const val TABS_MAX = ${FRAME_TABS_MAX}

  const val TITLE_MAX = ${FRAME_TITLE_MAX}

  val DEFAULT_SCALE: Float = SCALES.getValue(${kotlinString(DEFAULT_FRAME_LAYOUT.scale)})

  val DEFAULT_TABS: List<TabLayout> = listOf(
${DEFAULT_FRAME_LAYOUT.tabs
  .map(
    ({ id, title, areaChips, pages }) =>
      `    tab(${kotlinString(id)}, ${kotlinString(title)}, ${areaChips}, listOf(${pages.map((page) => cards(page.cards)).join(', ')})),`,
  )
  .join('\n')}
  )

  val DEFAULT_IDLE: List<Card> = ${cards(DEFAULT_FRAME_LAYOUT.idle)}

  private fun tab(id: String, title: String, areaChips: Boolean, pages: List<List<Card>>) =
    TabLayout(id, title, areaChips, pages.flatten(), null, pages)

  const val PANEL_OPACITY_MIN = ${FRAME_PANEL.opacity.min}
  const val PANEL_OPACITY_MAX = ${FRAME_PANEL.opacity.max}
  const val PANEL_OPACITY_DEFAULT = ${FRAME_PANEL.opacity.default}
  const val PANEL_BLUR_MIN = ${FRAME_PANEL.blur.min}
  const val PANEL_BLUR_MAX = ${FRAME_PANEL.blur.max}
  const val PANEL_BLUR_DEFAULT = ${FRAME_PANEL.blur.default}
  const val PANEL_STRONG_LIFT = ${FRAME_PANEL.strongLift}

  data class Box(val id: String, val x: Int, val y: Int, val w: Int, val h: Int)

  class PackCase(val name: String, val cards: List<Box>, val pages: List<List<Box>>)

  val PACK_CASES: List<PackCase> = listOf(
${FRAME_PACK_CASES.map(
  (item) =>
    `    PackCase(\n      ${kotlinString(item.name)},\n      listOf(${item.cards.map(box).join(', ')}),\n      listOf(${item.pages.map((page) => `listOf(${page.map(box).join(', ')})`).join(', ')}),\n    ),`,
).join('\n')}
  )

  class ShuffleCase(val name: String, val count: Int, val draws: List<Double>, val last: Int?, val round: List<Int>)

  val SHUFFLE_CASES: List<ShuffleCase> = listOf(
${FRAME_SHUFFLE_CASES.map(
  ({ name, count, draws, last, round }) =>
    `    ShuffleCase(${kotlinString(name)}, ${count}, listOf(${draws.map(kotlinDouble).join(', ')}), ${last ?? 'null'}, listOf(${round.join(', ')})),`,
).join('\n')}
  )

  class CenterCase(val name: String, val cards: List<Box>, val x: Double, val y: Double)

  val CENTER_CASES: List<CenterCase> = listOf(
${FRAME_CENTER_CASES.map(
  (item) =>
    `    CenterCase(${kotlinString(item.name)}, listOf(${item.cards.map(box).join(', ')}), ${kotlinDouble(item.offset.x)}, ${kotlinDouble(item.offset.y)}),`,
).join('\n')}
  )
}
`;

const glyphs = `// Generated by tools/generate.ts from apps/frame/src/ui/glyphs.ts and @visor/frame-shared/weather/glyphs. Don't edit.
package com.visor.frame.generated

/**
 * The frame's own icons and the weather's, by name: Lucide's (lucide.dev, ISC License; some from
 * Feather, MIT License) on a 24 by 24 grid as path data, stroked 2 px with round ends.
 */
object FrameGlyphs {
  val SHAPES: Map<String, List<String>> = mapOf(
${Object.entries({ ...FRAME_WEATHER_GLYPHS, ...FRAME_GLYPHS })
  .map(
    ([name, node]) =>
      `    ${kotlinString(name)} to listOf(${node.map((element) => kotlinString(pathOf(element))).join(', ')}),`,
  )
  .join('\n')}
  )

  val FILLED: Set<String> = setOf(${FRAME_FILLED_GLYPHS.map(kotlinString).join(', ')})

  /** A two-tone icon's parts: the paths before \`at\` take the first tone, the rest the second. */
  class Parts(val at: Int, val first: String, val second: String)

  val PARTS: Map<String, Parts> = mapOf(
${Object.entries(FRAME_WEATHER_GLYPH_PARTS)
  .map(
    ([name, parts]) =>
      `    ${kotlinString(name)} to Parts(${parts.at}, ${kotlinString(parts.tones[0])}, ${kotlinString(parts.tones[1])}),`,
  )
  .join('\n')}
  )
}
`;

const rules = `// Generated by tools/generate.ts from @visor/frame-shared's devices and layout/cards, and the web frame's camera and home rules. Don't edit.
package com.visor.frame.generated

import com.visor.frame.logic.Dial
import com.visor.frame.logic.FanSpeed
import com.visor.frame.logic.White

object FrameCardRules {
  val DIAL_CELSIUS = ${kotlinDouble(FRAME_DIAL_RANGES.celsius.min)} to ${kotlinDouble(FRAME_DIAL_RANGES.celsius.max)}
  val DIAL_FAHRENHEIT = ${kotlinDouble(FRAME_DIAL_RANGES.fahrenheit.min)} to ${kotlinDouble(FRAME_DIAL_RANGES.fahrenheit.max)}

  val WHITES: List<White> = listOf(
${FRAME_WHITES.map(({ kelvin, label, color }) => `    White(${kelvin}, ${kotlinString(label)}, ${argb(color)}),`).join('\n')}
  )

  const val CHIPS_CELL_WIDTH = ${CHIPS_CELL.width}

  const val LIGHT_SNAP = ${FRAME_LIGHT_STEP_RULES.snap}
  const val LIGHT_LIT = ${FRAME_LIGHT_STEP_RULES.lit}
  const val LIGHT_REACH = ${FRAME_LIGHT_STEP_RULES.reach}f

  class LightTapCase(val at: Float, val length: Float, val steps: List<Int>, val shows: Int)

  class LightLevelCase(val level: Int, val steps: List<Int>, val shows: Int?)

  val LIGHT_TAP_CASES: List<LightTapCase> = listOf(
${FRAME_LIGHT_STEP_CASES.tap
  .map(
    ({ at, length, steps = FRAME_LIGHT_STEPS, shows }) =>
      `    LightTapCase(${at}f, ${length}f, listOf(${steps.join(', ')}), ${shows}),`,
  )
  .join('\n')}
  )

  val LIGHT_DRAG_CASES: List<LightLevelCase> = listOf(
${FRAME_LIGHT_STEP_CASES.drag
  .map(
    ({ level, steps = FRAME_LIGHT_STEPS, shows }) =>
      `    LightLevelCase(${level}, listOf(${steps.join(', ')}), ${shows}),`,
  )
  .join('\n')}
  )

  val LIGHT_LIT_CASES: List<LightLevelCase> = listOf(
${FRAME_LIGHT_STEP_CASES.lit
  .map(
    ({ level, shows }) =>
      `    LightLevelCase(${level}, listOf(${FRAME_LIGHT_STEPS.join(', ')}), ${shows ?? 'null'}),`,
  )
  .join('\n')}
  )

  class SizeCase(val rule: String, val w: Int, val h: Int, val shows: String)

  val SIZE_CASES: List<SizeCase> = listOf(
${Object.entries(FRAME_SIZE_CASES)
  .flatMap(([rule, cases]) =>
    cases.map(
      ([w, h, shows]) => `    SizeCase(${kotlinString(rule)}, ${w}, ${h}, ${kotlinString(shows)}),`,
    ),
  )
  .join('\n')}
  )

  class DialPlanCase(
    val width: Float,
    val height: Float,
    val scale: Float,
    val footer: Boolean,
    val diameter: Float,
    val steps: Dial.Steps,
    val showsFooter: Boolean,
  )

  val DIAL_PLAN_CASES: List<DialPlanCase> = listOf(
${DIAL_PLAN_CASES.map(({ size, scale, footer, shows }) => {
  const { width, height } = cardPixels(size, scale);

  return `    DialPlanCase(${width}f, ${height}f, ${scale}f, ${footer}, ${shows.diameter}f, Dial.Steps.${shows.steps.toUpperCase()}, ${shows.footer}),`;
}).join('\n')}
  )

  class DialTextCase(val diameter: Float, val scale: Float, val action: Float, val target: Float, val now: Float)

  val DIAL_TEXT_CASES: List<DialTextCase> = listOf(
${DIAL_TEXT_CASES.map(
  ({ diameter, scale, shows }) =>
    `    DialTextCase(${diameter}f, ${scale}f, ${shows.action}f, ${shows.target}f, ${shows.now}f),`,
).join('\n')}
  )

  class LightCase(
    val name: String,
    val kind: String,
    val dimmable: Boolean?,
    val brightness: Double?,
    val colorTemp: Double?,
    val minColorTemp: Double?,
    val rgb: List<Double>?,
    val dims: Boolean,
    val color: Int,
  )

  val LIGHT_CASES: List<LightCase> = listOf(
${FRAME_LIGHT_CASES.map(
  ({ name, light, dimmable, color }) =>
    `    LightCase(${[
      kotlinString(name),
      kotlinString(light.kind ?? 'light'),
      light.dimmable === undefined ? 'null' : `${light.dimmable}`,
      ...[light.brightness, light.colorTemp, light.minColorTemp].map((value) =>
        value === undefined ? 'null' : kotlinDouble(value),
      ),
      light.rgb ? `listOf(${light.rgb.map(kotlinDouble).join(', ')})` : 'null',
      `${dimmable}`,
      argb(color),
    ].join(', ')}),`,
).join('\n')}
  )

  val HUMANIZE_CASES: List<Pair<String, String>> = listOf(
${FRAME_HUMANIZE_CASES.map(([name, shows]) => `    ${kotlinString(name)} to ${kotlinString(shows)},`).join('\n')}
  )

  class ClimateCase(val name: String, val state: String, val hvacAction: String?, val target: Double?, val action: String, val icon: String, val text: String)

  val CLIMATE_CASES: List<ClimateCase> = listOf(
${FRAME_CLIMATE_CASES.map(
  ({ name, climate, action, shows }) =>
    `    ClimateCase(${[
      kotlinString(name),
      kotlinString(climate.state),
      climate.hvacAction === undefined ? 'null' : kotlinString(climate.hvacAction),
      climate.target === undefined ? 'null' : kotlinDouble(climate.target),
      kotlinString(action),
      kotlinString(shows.icon),
      kotlinString(shows.text),
    ].join(', ')}),`,
).join('\n')}
  )

  class StateTextCase(
    val kind: String,
    val state: String,
    val unit: String?,
    val brightness: Double?,
    val mediaTitle: String?,
    val hvacAction: String?,
    val target: Double?,
    val shows: String,
  )

  val STATE_TEXT_CASES: List<StateTextCase> = listOf(
${FRAME_STATE_TEXT_CASES.map(
  ({ kind, state, unit, brightness, mediaTitle, hvacAction, target, shows }) =>
    `    StateTextCase(${[
      kotlinString(kind),
      kotlinString(state),
      unit === undefined ? 'null' : kotlinString(unit),
      brightness === undefined ? 'null' : kotlinDouble(brightness),
      mediaTitle === undefined ? 'null' : kotlinString(mediaTitle),
      hvacAction === undefined ? 'null' : kotlinString(hvacAction),
      target === undefined ? 'null' : kotlinDouble(target),
      kotlinString(shows),
    ].join(', ')}),`,
).join('\n')}
  )

  class FanSpeedCase(val name: String, val speeds: Int?, val shows: List<FanSpeed>)

  val FAN_SPEED_CASES: List<FanSpeedCase> = listOf(
${FRAME_FAN_SPEED_CASES.map(
  ({ name, speeds, shows }) =>
    `    FanSpeedCase(${kotlinString(name)}, ${speeds ?? 'null'}, listOf(${shows.map(({ percent, label }) => `FanSpeed(${percent}, ${kotlinString(label)})`).join(', ')})),`,
).join('\n')}
  )

  val COVER_POSITIONS: List<Int> = listOf(${FRAME_COVER_POSITIONS.join(', ')})

  val COVER_TILTS: List<Pair<Int, String>> = listOf(${FRAME_COVER_TILTS.map(({ position, label }) => `${position} to ${kotlinString(label)}`).join(', ')})

  class TiltCase(val tilt: Double, val shows: Int)

  val TILT_CASES: List<TiltCase> = listOf(${FRAME_TILT_CASES.map(({ tilt, shows }) => `TiltCase(${kotlinDouble(tilt)}, ${shows})`).join(', ')})

  class DueCase(val due: String?, val overdue: Boolean, val today: String, val label: String?, val long: String?)

  val DUE_CASES: List<DueCase> = listOf(
${FRAME_DUE_CASES.map(
  ({ due, overdue, today, label, long }) =>
    `    DueCase(${due === undefined ? 'null' : kotlinString(due)}, ${overdue}, ${kotlinString(today)}, ${label === undefined ? 'null' : kotlinString(label)}, ${long === undefined ? 'null' : kotlinString(long)}),`,
).join('\n')}
  )

  class TimeCase(val say: String, val at: String, val now: String, val end: String?, val text: String)

  val TIME_CASES: List<TimeCase> = listOf(
${FRAME_TIME_CASES.map(
  ({ say, at, now, end, text }) =>
    `    TimeCase(${[say, at, now].map(kotlinString).join(', ')}, ${end === undefined ? 'null' : kotlinString(end)}, ${kotlinString(text)}),`,
).join('\n')}
  )

  class DurationCase(val say: String, val ms: Long, val text: String)

  val DURATION_CASES: List<DurationCase> = listOf(
${FRAME_DURATION_CASES.map(({ say, ms, text }) => `    DurationCase(${kotlinString(say)}, ${ms}L, ${kotlinString(text)}),`).join('\n')}
  )

  class ReadingCase(val state: String, val unit: String?, val text: String)

  val READING_CASES: List<ReadingCase> = listOf(
${FRAME_READING_CASES.map(
  ({ state, unit, text }) =>
    `    ReadingCase(${kotlinString(state)}, ${unit === undefined ? 'null' : kotlinString(unit)}, ${kotlinString(text)}),`,
).join('\n')}
  )

  class CameraEventCase(val ring: String?, val motion: String?, val now: String, val shows: String)

  val CAMERA_EVENT_CASES: List<CameraEventCase> = listOf(
${FRAME_CAMERA_EVENT_CASES.map(({ ring, motion, now, shows }) => `    CameraEventCase(${[ring, motion].map((at) => (at ? kotlinString(at) : 'null')).join(', ')}, ${kotlinString(now)}, ${kotlinString(shows)}),`).join('\n')}
  )

  class VacuumStatusCase(val state: String, val battery: Double?, val shows: String)

  val VACUUM_STATUS_CASES: List<VacuumStatusCase> = listOf(
${FRAME_VACUUM_STATUS_CASES.map(
  ({ state, battery, shows }) =>
    `    VacuumStatusCase(${kotlinString(state)}, ${battery === undefined ? 'null' : kotlinDouble(battery)}, ${kotlinString(shows)}),`,
).join('\n')}
  )

  val VACUUM_OPTION_CASES: List<Pair<String, String>> = listOf(${FRAME_VACUUM_OPTION_CASES.map(([option, shows]) => `${kotlinString(option)} to ${kotlinString(shows)}`).join(', ')})

  class ShownOptionsCase(val options: List<String>, val current: String?, val shows: List<String>)

  val VACUUM_SHOWN_OPTIONS_CASES: List<ShownOptionsCase> = listOf(
${FRAME_VACUUM_SHOWN_OPTIONS_CASES.map(
  ({ options, current, shows }) =>
    `    ShownOptionsCase(${kotlinStrings(options)}, ${current === undefined ? 'null' : kotlinString(current)}, ${kotlinStrings(shows)}),`,
).join('\n')}
  )

  class UpkeepPartCase(val kind: String, val hours: Double?, val percent: Double?, val due: Boolean, val shows: String)

  val UPKEEP_PART_CASES: List<UpkeepPartCase> = listOf(
${FRAME_UPKEEP_PART_CASES.map(
  ({ part: { kind, hours, percent }, due, shows }) =>
    `    UpkeepPartCase(${[
      kotlinString(kind),
      hours === undefined ? 'null' : kotlinDouble(hours),
      percent === undefined ? 'null' : kotlinDouble(percent),
      `${due}`,
      kotlinString(shows),
    ].join(', ')}),`,
).join('\n')}
  )

  class UpkeepFactCase(val on: Boolean, val problem: Boolean, val shows: String, val wants: Boolean)

  val UPKEEP_FACT_CASES: List<UpkeepFactCase> = listOf(
${FRAME_UPKEEP_FACT_CASES.map(({ on, problem, shows, wants }) => `    UpkeepFactCase(${on}, ${problem}, ${kotlinString(shows)}, ${wants}),`).join('\n')}
  )

  val UPKEEP_LENGTH_CASES: List<Pair<Double, String>> = listOf(${FRAME_UPKEEP_TEXT_CASES.length.map(([minutes, shows]) => `${kotlinDouble(minutes)} to ${kotlinString(shows)}`).join(', ')})

  class UpkeepTotalCase(val value: Double, val unit: String?, val shows: String)

  val UPKEEP_TOTAL_CASES: List<UpkeepTotalCase> = listOf(
${FRAME_UPKEEP_TEXT_CASES.total.map(({ value, unit, shows }) => `    UpkeepTotalCase(${kotlinDouble(value)}, ${unit === undefined ? 'null' : kotlinString(unit)}, ${kotlinString(shows)}),`).join('\n')}
  )

  class UpkeepSpanCase(val from: String, val to: String, val shows: String)

  val UPKEEP_SPAN_CASES: List<UpkeepSpanCase> = listOf(
${FRAME_UPKEEP_TEXT_CASES.span.map(({ from, to, shows }) => `    UpkeepSpanCase(${[from, to, shows].map(kotlinString).join(', ')}),`).join('\n')}
  )

  class SensorScaleCase(val name: String, val values: List<Double>, val low: Double, val high: Double, val ticks: List<Double>)

  val SENSOR_SCALE_CASES: List<SensorScaleCase> = listOf(
${FRAME_SENSOR_SCALE_CASES.map(
  ({ name, values, shows }) =>
    `    SensorScaleCase(${kotlinString(name)}, listOf(${values.map(kotlinDouble).join(', ')}), ${kotlinDouble(shows.low)}, ${kotlinDouble(shows.high)}, listOf(${shows.ticks.map(kotlinDouble).join(', ')})),`,
).join('\n')}
  )

  class ThresholdStop(val at: Double, val token: String)

  val SENSOR_THRESHOLDS: Map<String, List<ThresholdStop>> = mapOf(
    ${kotlinString('°F')} to listOf(${FRAME_SENSOR_THRESHOLDS.temperatureF.map(({ at, token }) => `ThresholdStop(${kotlinDouble(at)}, ${kotlinString(token)})`).join(', ')}),
    ${kotlinString('°C')} to listOf(${FRAME_SENSOR_THRESHOLDS.temperatureC.map(({ at, token }) => `ThresholdStop(${kotlinDouble(at)}, ${kotlinString(token)})`).join(', ')}),
    ${kotlinString('%')} to listOf(${FRAME_SENSOR_THRESHOLDS.humidity.map(({ at, token }) => `ThresholdStop(${kotlinDouble(at)}, ${kotlinString(token)})`).join(', ')}),
  )

  class TimelineBlockCase(val id: String, val from: Float, val to: Float)

  class TimelineHitCase(
    val name: String,
    val blocks: List<TimelineBlockCase>,
    val x: Float,
    val y: Float,
    val width: Float,
    val touchWidth: Float,
    val maxY: Float,
    val hit: String?,
  )

  val TIMELINE_HIT_CASES: List<TimelineHitCase> = listOf(
${FRAME_TIMELINE_HIT_CASES.map(
  ({ name, blocks, x, y, width, touchWidth, maxY, hit }) =>
    `    TimelineHitCase(${kotlinString(name)}, listOf(${blocks.map((block) => `TimelineBlockCase(${kotlinString(block.id)}, ${block.from}f, ${block.to}f)`).join(', ')}), ${x}f, ${y}f, ${width}f, ${touchWidth}f, ${maxY}f, ${hit === undefined ? 'null' : kotlinString(hit)}),`,
).join('\n')}
  )
}
`;

const routeFunction = ([name, path]: [string, string]) => {
  const parts = [...path.matchAll(/:(\w+)/g)].map(([, part]) => part ?? '');
  const built = path.replaceAll(/:(\w+)/g, (_, part: string) => `\${encode(${part})}`);

  return `  fun ${name}(${parts.map((part) => `${part}: String`).join(', ')}) = "${FRAME_API_PATH}${built}"`;
};

const paths = `// Generated by tools/generate.ts from @visor/frame-shared/wire/frame's FRAME_ROUTES. Don't edit.
package com.visor.frame.generated

import java.net.URLEncoder

object FramePaths {
  private fun encode(part: String) = URLEncoder.encode(part, "UTF-8").replace("+", "%20")

${Object.entries(FRAME_ROUTES).map(routeFunction).join('\n')}
}
`;

const sectionNames = [...FrameEventNames, FRAME_SERVERS_EVENT];

const photoSourceKinds = FramePhotoSourceSchema.def.options.flatMap(
  (option) => option.shape.kind.def.values,
);

const wireNames = (prefix: string, names: readonly string[]) =>
  names
    .map((name) => `  const val ${prefix}_${name.toUpperCase()} = ${kotlinString(name)}`)
    .join('\n');

const wire = `// Generated by tools/generate.ts from @visor/frame-shared/wire/frame, wire/camera and wire/update. Don't edit.
package com.visor.frame.generated

object FrameWire {
  const val APP_HEADER = ${kotlinString(FRAME_APP_HEADER)}
  const val BUILD_HEADER = ${kotlinString(FRAME_BUILD_HEADER)}
  const val SIGNER_HEADER = ${kotlinString(FRAME_SIGNER_HEADER)}
  const val CA_HEADER = ${kotlinString(FRAME_CA_HEADER)}
  const val COOKIE = ${kotlinString(FRAME_COOKIE)}
  const val API_PATH = ${kotlinString(FRAME_API_PATH)}
  const val PAGE_PATH = ${kotlinString(FRAME_PAGE_PATH)}

  const val APP_PACKAGE = ${kotlinString(FRAME_APP_PACKAGE)}
  const val UPDATE_EVENT = ${kotlinString(FRAME_UPDATE_EVENT)}
  const val APK_MAX_BYTES = ${FRAME_APK_MAX_BYTES}L
  const val UPDATE_REASON_MAX = ${FRAME_UPDATE_REASON_MAX}
  const val VERSION_CODE_MAX = ${FRAME_VERSION_CODE_MAX}
  const val VERSION_NAME_MAX = ${FRAME_VERSION_NAME_MAX}
  const val RING_EVENT = ${kotlinString(FRAME_RING_EVENT)}
  const val CAMERA_ENTITY_PATTERN = ${kotlinString(FRAME_CAMERA_ENTITY_PATTERN.source)}
  const val CAMERA_ENTITY_MAX = ${FRAME_CAMERA_ENTITY_MAX}
  const val PHOTO_MIN_SECONDS = ${FRAME_PHOTO_SECONDS.min}
  const val SLIDE_FADE_MS = ${FRAME_SLIDESHOW.fadeMs}L
  const val SLIDE_RETRY_MS = ${FRAME_SLIDESHOW.retryMs}L
  const val VOICE_LINGER_MS = ${FRAME_GATES.voiceLingerMs}L
  const val CAMERA_LINGER_MS = ${FRAME_GATES.cameraLingerMs}L
  const val RING_MS = ${FRAME_GATES.ringMs}L
  const val CLIMATE_PAUSE_MS = ${FRAME_GATES.climatePauseMs}L
  const val NOTICE_MS = ${FRAME_NOTICE_MS}L
  const val HOME_SETTLE_MS = ${FRAME_HOME_SETTLE_MS}L
  const val CHAT_POLL_MS = ${FRAME_CHAT.pollMs}L
  const val CHAT_LISTEN_MS = ${FRAME_CHAT.listenMs}L
  const val LINK_TITLE_MAX = ${FRAME_LINK_TITLE_MAX}
  const val REVEAL_WORDS = ${FRAME_REVEAL_WORDS}
  const val ALARM_CODE_MAX = ${FRAME_ALARM_CODE_MAX}

  const val STREAM_SILENCE_MS = ${FRAME_STREAM.silenceMs}L
  const val STREAM_FIRST_RETRY_MS = ${FRAME_STREAM.firstRetryMs}L
  const val STREAM_LAST_RETRY_MS = ${FRAME_STREAM.lastRetryMs}L
${wireNames(
  'PHOTO_ORDER',
  FRAME_PHOTO_ORDERS.map(({ id }) => id),
)}
${wireNames('PHOTO_SOURCE', photoSourceKinds)}

  const val DEVICE_NAME_MAX = ${FRAME_LIMITS.deviceName}
  const val SHOWING_MAX = ${FRAME_LIMITS.showing}

${wireNames('ENTITY_KIND', FrameEntityKindSchema.options)}

${wireNames('VOICE_PHASE', FrameVoiceSchema.shape.phase.options)}

${wireNames('UPDATE_STATE', FrameUpdateReportSchema.shape.state.options)}

  const val SETUP_VERSION = ${FRAME_SETUP_VERSION}L
  val SETUP_FIELDS: Set<String> = setOf(${Object.keys(FrameSetupSchema.shape).map(kotlinString).join(', ')})
  const val SETUP_URL_MAX = ${FRAME_SETUP.urlMax}
  const val SETUP_FINGERPRINT_PATTERN = ${kotlinString(FRAME_SETUP.fingerprint.source)}
  const val SETUP_CODE_MIN = ${FRAME_SETUP.code.min}
  const val SETUP_CODE_MAX = ${FRAME_SETUP.code.max}

  const val AUTHORITIES_MAX = ${FRAME_AUTHORITIES_MAX}
  const val PEM_MAX = ${PEM_MAX}

  const val KEYS_MAX = ${FRAME_KEYS_MAX}

  val MEDIA_REPEATS: List<String> = listOf(${FRAME_MEDIA_REPEATS.map(kotlinString).join(', ')})

${wireNames('SECTION', sectionNames)}
}
`;

const markdown = `// Generated by tools/generate.ts from the web frame's today/markdown-cases.ts. Don't edit.
package com.visor.frame.generated

object FrameMarkdownCases {
  class Case(val name: String, val source: String, val shows: String)

  val CASES: List<Case> = listOf(
${MARKDOWN_CASES.map(({ name, source, shows }) => `    Case(${kotlinString(name)}, ${kotlinString(source)}, ${kotlinString(shows)}),`).join('\n')}
  )

  class Stress(val name: String, val unit: String, val times: Int)

  val STRESS: List<Stress> = listOf(
${MARKDOWN_STRESS.map(({ name, unit, times }) => `    Stress(${kotlinString(name)}, ${kotlinString(unit)}, ${times}),`).join('\n')}
  )
}
`;

const ints = (values: readonly number[]) => `intArrayOf(${values.join(', ')})`;

const qr = `// Generated by tools/generate.ts from the web frame's today/qr-cases.ts. Don't edit.
package com.visor.frame.generated

object FrameQrCases {
  class Case(val name: String, val prefix: String, val fill: String, val count: Int, val version: Int?, val mask: Int?, val digest: String?) {
    val text get() = prefix + fill.repeat(count)
  }

  val CASES: List<Case> = listOf(
${QR_CASES.map(
  ({ name, prefix, fill = '', count = 0, shows }) =>
    `    Case(${[kotlinString(name), kotlinString(prefix), kotlinString(fill), count, shows?.version ?? 'null', shows?.mask ?? 'null', shows ? kotlinString(shows.digest) : 'null'].join(', ')}),`,
).join('\n')}
  )

  class ErrorCorrection(val data: IntArray, val ecc: IntArray)

  val ERROR_CORRECTION: List<ErrorCorrection> = listOf(
${QR_SPEC.errorCorrection.map(({ data, ecc }) => `    ErrorCorrection(${ints(data)}, ${ints(ecc)}),`).join('\n')}
  )

  val FORMAT: List<String> = listOf(${QR_SPEC.format.map(kotlinString).join(', ')})

  const val VERSION = ${kotlinString(QR_SPEC.version)}

  val CAPACITY = ${ints(QR_SPEC.capacity)}

  val ALIGNMENT: List<Pair<Int, List<Int>>> = listOf(
${QR_SPEC.alignment.map(([version, centers]) => `    ${version} to listOf(${centers.join(', ')}),`).join('\n')}
  )
}
`;

const kotlinNullable = <T>(value: T | undefined, write: (value: T) => string) =>
  value === undefined ? 'null' : write(value);

const media = `// Generated by tools/generate.ts from the web frame's home/media-cases.ts. Don't edit.
package com.visor.frame.generated

import com.visor.frame.data.HomeCall

object FrameMediaCases {
  class PositionCase(
    val name: String,
    val state: String,
    val position: Double?,
    val duration: Double?,
    val sinceMs: Long,
    val shows: Double?,
  )

  val POSITION_CASES: List<PositionCase> = listOf(
${MEDIA_POSITION_CASES.map(
  ({ name, state, position, duration, sinceMs, shows }) =>
    `    PositionCase(${[
      kotlinString(name),
      kotlinString(state),
      kotlinNullable(position, kotlinDouble),
      kotlinNullable(duration, kotlinDouble),
      `${sinceMs}L`,
      kotlinNullable(shows, kotlinDouble),
    ].join(', ')}),`,
).join('\n')}
  )

  class TimeCase(val seconds: Double, val shows: String)

  val TIME_CASES: List<TimeCase> = listOf(
${TRACK_TIME_CASES.map(({ seconds, shows }) => `    TimeCase(${kotlinDouble(seconds)}, ${kotlinString(shows)}),`).join('\n')}
  )

  class LineCase(val room: String?, val source: String?, val state: String, val shows: String)

  val LINE_CASES: List<LineCase> = listOf(
${MEDIA_LINE_CASES.map(
  ({ room, source, state, shows }) =>
    `    LineCase(${kotlinNullable(room, kotlinString)}, ${kotlinNullable(source, kotlinString)}, ${kotlinString(state)}, ${kotlinString(shows)}),`,
).join('\n')}
  )

  class SpeakerCase(val id: String, val groups: Boolean, val members: List<String>)

  class PlayOnCase(val name: String, val speaker: String, val speakers: List<SpeakerCase>, val shows: List<Pair<String, Boolean>>)

  val PLAY_ON_CASES: List<PlayOnCase> = listOf(
${PLAY_ON_CASES.map(
  ({ name, speaker, speakers, shows }) =>
    `    PlayOnCase(${kotlinString(name)}, ${kotlinString(speaker)}, listOf(${speakers.map(({ id, groups, members }) => `SpeakerCase(${kotlinString(id)}, ${groups}, ${kotlinStrings(members)})`).join(', ')}), listOf(${shows.map(([id, on]) => `${kotlinString(id)} to ${on}`).join(', ')})),`,
).join('\n')}
  )

  class GroupCallCase(val speaker: String, val other: String, val on: Boolean, val shows: HomeCall)

  val GROUP_CALL_CASES: List<GroupCallCase> = listOf(
${GROUP_CALL_CASES.map(
  ({ speaker, other, on, shows }) =>
    `    GroupCallCase(${kotlinString(speaker)}, ${kotlinString(other)}, ${on}, HomeCall(${kotlinString(shows.entity)}, ${kotlinString(shows.service)}, members = ${kotlinNullable(shows.data?.members, kotlinStrings)})),`,
).join('\n')}
  )
}
`;

const deviceEntity = ({
  kind,
  speeds,
  percentage,
  oscillating,
  position,
  tilt,
  deviceClass,
}: DeviceCase) =>
  `Entity(${kotlinString(`${kind}.case`)}, EntityKind.${kind.toUpperCase()}, "Case", null, "on", false, ${[
    `speeds = ${kotlinNullable(speeds, String)}`,
    `percentage = ${kotlinNullable(percentage, kotlinDouble)}`,
    `oscillating = ${kotlinNullable(oscillating, String)}`,
    `position = ${kotlinNullable(position, kotlinDouble)}`,
    `tilt = ${kotlinNullable(tilt, kotlinDouble)}`,
    `deviceClass = ${kotlinNullable(deviceClass, kotlinString)}`,
  ].join(', ')})`;

const devices = `// Generated by tools/generate.ts from the web frame's home/device-cases.ts. Don't edit.
package com.visor.frame.generated

import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind

object FrameDeviceCases {
  class FanStatusCase(val name: String, val device: Entity, val on: Boolean, val shows: String)

  val FAN_STATUS_CASES: List<FanStatusCase> = listOf(
${FAN_STATUS_CASES.map(
  ({ name, device, on, shows }) =>
    `    FanStatusCase(${kotlinString(name)}, ${deviceEntity(device)}, ${on}, ${kotlinString(shows)}),`,
).join('\n')}
  )

  class ViewCase(val name: String, val device: Entity, val opens: Boolean)

  val VIEW_CASES: List<ViewCase> = listOf(
${DEVICE_VIEW_CASES.map(
  ({ name, device, opens }) =>
    `    ViewCase(${kotlinString(name)}, ${deviceEntity(device)}, ${opens}),`,
).join('\n')}
  )

  class SpeedsFitCase(val device: Entity, val width: Float, val fits: Boolean)

  val SPEEDS_FIT_CASES: List<SpeedsFitCase> = listOf(
${SPEEDS_FIT_CASES.map(
  ({ device, width, fits }) => `    SpeedsFitCase(${deviceEntity(device)}, ${width}f, ${fits}),`,
).join('\n')}
  )

  class CoverWordsCase(val device: Entity, val shows: Pair<String, String>)

  val COVER_WORDS_CASES: List<CoverWordsCase> = listOf(
${COVER_WORDS_CASES.map(
  ({ device, shows }) =>
    `    CoverWordsCase(${deviceEntity(device)}, ${kotlinString(shows.up)} to ${kotlinString(shows.down)}),`,
).join('\n')}
  )

  val POSITION_TEXT_CASES: List<Pair<Int, String>> = listOf(${POSITION_TEXT_CASES.map(({ position, shows }) => `${position} to ${kotlinString(shows)}`).join(', ')})
}
`;

const CALENDAR_ICON_LUCIDE: Record<CalendarIcon, string> = {
  calendar: 'calendar-days',
  cake: 'cake',
  trash: 'trash-2',
  recycle: 'recycle',
  party: 'party-popper',
  users: 'users',
  user: 'user',
  briefcase: 'briefcase',
  school: 'graduation-cap',
  trophy: 'trophy',
  plane: 'plane',
  health: 'stethoscope',
  pet: 'paw-print',
  receipt: 'receipt',
  church: 'church',
};

const CALENDAR_UI_LUCIDE: Record<string, string> = {
  calendarDays: 'calendar-days',
  chevronDown: 'chevron-down',
  slidersHorizontal: 'sliders-horizontal',
  panelRightClose: 'panel-right-close',
  panelRightOpen: 'panel-right-open',
  bell: 'bell',
  bellOff: 'bell-off',
  alarmClock: 'alarm-clock',
  checkSquare: 'square-check-big',
};

const calendarIconEntries = await Promise.all([
  ...Object.entries(CALENDAR_ICON_LUCIDE).map(
    async ([name, lucide]) => [`cal:${name}`, await lucideIcon(lucide)] as const,
  ),
  ...Object.entries(CALENDAR_UI_LUCIDE).map(
    async ([name, lucide]) => [name, await lucideIcon(lucide)] as const,
  ),
]);

const calendarIcons = `// Generated by tools/generate.ts from lucide-react for the Android Calendar tab. Don't edit.
package com.visor.frame.generated

object FrameCalendarIcons {
  val SHAPES: Map<String, List<String>> = mapOf(
${calendarIconEntries.map(([name, node]) => `    ${kotlinString(name)} to listOf(${node.map((element) => kotlinString(pathOf(element))).join(', ')}),`).join('\n')}
  )
}
`;

const calendarEnum = (
  name: string,
  entries: readonly (readonly [string, string])[],
  of: string,
) => `enum class ${name}(val wire: String, val label: String) {
${entries.map(([id, label]) => `  ${id.toUpperCase()}(${kotlinString(id)}, ${kotlinString(label)}),`).join('\n')}
  ;

  companion object {
    ${of}
  }
}`;

const calendar = `// Generated by tools/generate.ts from @visor/frame-shared/wire/calendar. Don't edit.
package com.visor.frame.generated

${calendarEnum(
  'CalendarKind',
  Object.entries(FRAME_CALENDAR_KINDS).map(([id, { label }]) => [id, label] as const),
  'fun of(wire: String): CalendarKind? = entries.firstOrNull { it.wire == wire }',
)}

${calendarEnum(
  'CalendarViewMode',
  FRAME_CALENDAR_VIEWS.map(({ id, label }) => [id, label] as const),
  'fun of(wire: String?): CalendarViewMode = entries.firstOrNull { it.wire == wire } ?: entries.first()',
)}
`;

const serverText = `// Generated by tools/generate.ts from @visor/shared/bytes and integrations/beszel-system and beszel-format. Don't edit.
package com.visor.frame.generated

object FrameServerText {
  val BYTE_UNITS: List<String> = ${kotlinStrings(BYTE_UNITS)}
  val NICE_BYTE_STEPS: List<Int> = listOf(${NICE_BYTE_STEPS.join(', ')})
  const val DISK_WARN_PERCENT = ${kotlinDouble(DISK_WARN_PERCENT)}
  const val DISK_FULL_PERCENT = ${kotlinDouble(DISK_FULL_PERCENT)}
  const val TEMP_WARN_C = ${kotlinDouble(TEMP_WARN_C)}
  const val TEMP_HOT_C = ${kotlinDouble(TEMP_HOT_C)}
  const val TEMP_GROUP_THRESHOLD = ${TEMP_GROUP_THRESHOLD}

  class TempStop(val at: Double, val token: String)

  val TEMP_STOPS: List<TempStop> = listOf(${SERVER_TEMP_STOPS.map(({ at, token }) => `TempStop(${kotlinDouble(at)}, ${kotlinString(token)})`).join(', ')})

  class UsageCase(val used: Double, val total: Double, val text: String)

  class BytesCase(val bytes: Double, val text: String)

  class UptimeCase(val seconds: Double, val text: String)

  class ToneCase(val percent: Double, val tone: String)

  class TempToneCase(val celsius: Double, val tone: String)

  class TempCeilingCase(val values: List<Double>, val ceiling: Double)

  class SensorReading(val name: String, val celsius: Double)

  class ZoneResult(val name: String, val peak: Double, val min: Double, val count: Int, val detail: String?)

  class ThermalZonesCase(
    val name: String,
    val sensors: List<SensorReading>,
    val grouped: Boolean,
    val total: Int,
    val zones: List<ZoneResult>,
  )

  val USAGE_CASES: List<UsageCase> = listOf(
${beszelFormatCases.usage
  .map(
    ({ used, total, text }) =>
      `    UsageCase(${kotlinDouble(used)}, ${kotlinDouble(total)}, ${kotlinString(text)}),`,
  )
  .join('\n')}
  )

${(
  [
    ['BYTES', 'bytes'],
    ['RATE', 'rate'],
    ['NICE_RATE', 'niceRate'],
  ] as const
)
  .map(
    ([name, kind]) =>
      `  val ${name}_CASES: List<BytesCase> = listOf(
${beszelFormatCases[kind].map(({ bytes, text }) => `    BytesCase(${kotlinDouble(bytes)}, ${kotlinString(text)}),`).join('\n')}
  )`,
  )
  .join('\n\n')}

  val UPTIME_CASES: List<UptimeCase> = listOf(
${beszelFormatCases.uptime
  .map(({ seconds, text }) => `    UptimeCase(${kotlinDouble(seconds)}, ${kotlinString(text)}),`)
  .join('\n')}
  )

  val TONE_CASES: List<ToneCase> = listOf(
${beszelFormatCases.tone
  .map(({ percent, tone }) => `    ToneCase(${kotlinDouble(percent)}, ${kotlinString(tone)}),`)
  .join('\n')}
  )

  val TEMP_TONE_CASES: List<TempToneCase> = listOf(
${beszelFormatCases.temperatureTone
  .map(({ celsius, tone }) => `    TempToneCase(${kotlinDouble(celsius)}, ${kotlinString(tone)}),`)
  .join('\n')}
  )

  val TEMP_CEILING_CASES: List<TempCeilingCase> = listOf(
${beszelFormatCases.temperatureCeiling
  .map(
    ({ values, ceiling }) =>
      `    TempCeilingCase(listOf(${values.map(kotlinDouble).join(', ')}), ${kotlinDouble(ceiling)}),`,
  )
  .join('\n')}
  )

  val THERMAL_ZONE_CASES: List<ThermalZonesCase> = listOf(
${beszelFormatCases.thermalZones
  .map(
    ({ name, sensors, grouped, total, zones }) =>
      `    ThermalZonesCase(${kotlinString(name)}, listOf(${sensors.map((sensor) => `SensorReading(${kotlinString(sensor.name)}, ${kotlinDouble(sensor.celsius)})`).join(', ')}), ${grouped}, ${total}, listOf(${zones.map((zone) => `ZoneResult(${kotlinString(zone.name)}, ${kotlinDouble(zone.peak)}, ${kotlinDouble(zone.min)}, ${zone.count}, ${'detail' in zone && zone.detail !== undefined ? kotlinString(zone.detail) : 'null'})`).join(', ')})),`,
  )
  .join('\n')}
  )
}
`;

// oxlint-disable-next-line visor/comments -- JSON.stringify leaves private-use characters unescaped
// A private-use character JSON leaves alone, standing in for a template's argument.
const SLOT = '\uE000';

const constantName = (key: string) =>
  key.replaceAll(/[A-Z]/g, (letter) => `_${letter}`).toUpperCase();

const copyLine = ([key, value]: [string, string | ((name: string) => string)]) =>
  typeof value === 'string'
    ? `  const val ${constantName(key)} = ${kotlinString(value)}`
    : `  fun ${key}(name: String): String = ${kotlinString(value(SLOT)).replaceAll(SLOT, `\${name}`)}`;

const copy = `// Generated by tools/generate.ts from apps/frame/src/ui/copy.ts. Don't edit.
package com.visor.frame.generated

object FrameCopy {
${Object.entries(FRAME_COPY).map(copyLine).join('\n')}

${Object.entries(FRAME_VOICE_LABELS)
  .map(([phase, label]) => `  const val VOICE_${phase.toUpperCase()} = ${kotlinString(label)}`)
  .join('\n')}
}
`;

const folder = join(out, 'com/visor/frame/generated');

await mkdir(folder, { recursive: true });
await Bun.write(join(folder, 'MascotPixels.kt'), mascot);
await Bun.write(join(folder, 'FrameTalkEye.kt'), talkEye);
await Bun.write(join(folder, 'DefaultTokens.kt'), tokens);
await Bun.write(join(folder, 'FrameIcons.kt'), icons);
await Bun.write(join(folder, 'FrameCalendarIcons.kt'), calendarIcons);
await Bun.write(join(folder, 'FrameCalendar.kt'), calendar);
await Bun.write(join(folder, 'FrameWeather.kt'), weather);
await Bun.write(join(folder, 'FrameLayoutContract.kt'), layout);
await Bun.write(join(folder, 'FrameGlyphs.kt'), glyphs);
await Bun.write(join(folder, 'FrameCardRules.kt'), rules);
await Bun.write(join(folder, 'FramePaths.kt'), paths);
await Bun.write(join(folder, 'FrameWire.kt'), wire);
await Bun.write(join(folder, 'FrameMarkdownCases.kt'), markdown);
await Bun.write(join(folder, 'FrameQrCases.kt'), qr);
await Bun.write(join(folder, 'FrameMediaCases.kt'), media);
await Bun.write(join(folder, 'FrameDeviceCases.kt'), devices);
await Bun.write(join(folder, 'FrameServerText.kt'), serverText);
await Bun.write(join(folder, 'FrameCopy.kt'), copy);
