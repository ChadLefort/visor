import { FRAME_WEATHER_COLORS as WEATHER_COLORS } from '@visor/shared/frame-weather-colors';

const HEX = /^#[0-9a-f]{6}$/i;

const channels = (hex: string) =>
  [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));

/** A `#rrggbb` color at `alpha`. */
export const rgba = (hex: string, alpha: number) => `rgba(${channels(hex).join(', ')}, ${alpha})`;

const toHex = (values: number[]) =>
  `#${values
    .map((value) =>
      Math.round(Math.max(0, Math.min(255, value)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

/** `hex` with each channel times `share`: toward black below 1. */
const scaled = (hex: string, share: number) =>
  toHex(channels(hex).map((value) => Math.floor(value * share)));

/** `hex` moved `share` of the way to white. */
const lightened = (hex: string, share: number) =>
  toHex(channels(hex).map((value) => value + (255 - value) * share));

const luminance = (hex: string) => {
  const [red = 0, green = 0, blue = 0] = channels(hex);

  return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
};

// WCAG's relative luminance, for contrast.
const relative = (hex: string) => {
  const [red = 0, green = 0, blue = 0] = channels(hex).map((value) => {
    const share = value / 255;

    return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

const contrast = (one: string, other: string) => {
  const [light, dark] = [relative(one), relative(other)].sort((a, b) => b - a);

  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
};

/** `hex` moved `share` of the way to `toward`. */
const mixed = (hex: string, toward: string, share: number) => {
  const target = channels(toward);

  return toHex(channels(hex).map((value, index) => value + ((target[index] ?? 0) - value) * share));
};

/** `hex`, moved toward the theme's text just enough to read at 3:1 on each of `surfaces`. */
const readableOn = (hex: string, text: string, surfaces: readonly string[]) => {
  for (let share = 0; share < 1; share += 0.05) {
    const color = mixed(hex, text, share);

    if (surfaces.every((surface) => contrast(color, surface) >= 3)) return color;
  }

  return text;
};

// OKLab, to step a color's lightness and chroma while keeping its hue.
const linear = (value: number) => {
  const share = value / 255;

  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
};

const gamma = (value: number) =>
  255 * (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055);

const hueOf = (hex: string) => {
  const [red = 0, green = 0, blue = 0] = channels(hex).map(linear);
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);

  return Math.atan2(
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
  );
};

/**
 * `hex`'s hue at OKLCH lightness and chroma, as the desktop's `oklch(from …)` makes its chart
 * colors, which the frame's WebView can't do itself.
 */
const stepped = (hex: string, lightness: number, chroma: number) => {
  const hue = hueOf(hex);
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;

  return toHex(
    [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ].map((value) => gamma(Math.max(0, Math.min(1, value)))),
  );
};

/**
 * The two chart series, from the theme's blue and orange at steps checked for color blindness: on
 * a dark ground lighter and softer, on a light one deeper, as the desktop's Servers page draws them.
 */
const seriesColors = (blue: string, orange: string, light: boolean) =>
  light
    ? { 'series-first': stepped(blue, 0.55, 0.15), 'series-second': stepped(orange, 0.58, 0.14) }
    : { 'series-first': stepped(blue, 0.6, 0.11), 'series-second': stepped(orange, 0.63, 0.12) };

// The weather icons' parts in the weather's own colors; severe weather in the theme's orange.
const WEATHER_TONES = {
  'wx-sun': WEATHER_COLORS.sun,
  'wx-moon': WEATHER_COLORS.moon,
  'wx-cloud': WEATHER_COLORS.cloud,
  'wx-fog': WEATHER_COLORS.fog,
  'wx-rain': WEATHER_COLORS.rain,
  'wx-snow': WEATHER_COLORS.snow,
  'wx-bolt': WEATHER_COLORS.bolt,
  'wx-wind': WEATHER_COLORS.cloud,
} as const;

/** `hex`, lifted toward white just enough to read at 4.5:1 on black. */
const readableOnBlack = (hex: string) => {
  for (let share = 0; share < 1; share += 0.05) {
    const color = lightened(hex, share);

    if ((relative(color) + 0.05) / 0.05 >= 4.5) return color;
  }

  return '#ffffff';
};

/**
 * What the frame needs beyond a theme's tokens, worked out from them: the see-through grounds over a
 * photo for the voice and camera views (flat fills; the idle cards' panels take the owner's opacity
 * and blur instead), the darker dialog tint, the accent's glow and
 * its half-to-black edge for the mascot, and the night clock, which stays black in every theme with
 * its text in the theme's `dim` and `accent`, each lifted until it reads at 4.5:1 on black, a dark
 * panel for the voice over it, the weather icons' colors and the charts' two series.
 * Answers nothing for a token that isn't a six-digit hex, so the defaults stay.
 */
export const derivedTokens = (colors: Readonly<Record<string, string | undefined>>) => {
  const derived: Record<string, string> = {
    night: '#000000',
    'night-panel': 'rgba(0, 0, 0, 0.9)',
  };

  const hex = (name: string) => {
    const value = colors[name];

    return value && HEX.test(value) ? value.toLowerCase() : undefined;
  };

  const bg = hex('bg-solid');
  const accent = hex('accent');
  const dim = hex('dim');
  const blue = hex('blue');
  const orange = hex('orange');

  if (bg) {
    derived['over-photo'] = rgba(bg, 0.74);
    derived['over-photo-strong'] = rgba(bg, 0.9);
    derived.scrim = rgba(scaled(bg, luminance(bg) > 0.5 ? 0.1 : 0.4), 0.72);
  }

  if (accent) {
    derived['accent-dim'] = scaled(accent, 0.5);
    derived['accent-glow'] = rgba(accent, 0.28);
    derived['accent-glow-near'] = rgba(accent, 0.2);
    derived['night-accent'] = readableOnBlack(accent);
  }

  if (dim) derived['night-text'] = readableOnBlack(dim);

  // Weather icons in the theme's colors, each lifted toward the text where it would fade into the
  // page or a card.
  const text = hex('text');
  const panel = hex('panel-solid') ?? hex('panel');

  // As the board draws them; moved toward the text only where a light theme needs it to read.
  if (text && bg && panel) {
    for (const [name, color] of Object.entries(WEATHER_TONES))
      derived[name] = readableOn(color, text, [bg, panel]);

    if (orange) derived['wx-alert'] = readableOn(orange, text, [bg, panel]);
  }

  if (blue && orange && bg) Object.assign(derived, seriesColors(blue, orange, luminance(bg) > 0.5));

  return derived;
};
