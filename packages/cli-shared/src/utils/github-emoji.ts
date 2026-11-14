import { icons } from '@visor/cli-shared/theme/icons';

/** Maps common GitHub status, alert and subject shortcodes to nerd font icons; unknown codes pass through. */
const GITHUB_EMOJI_MAP: Record<string, string> = {
  white_check_mark: icons.success,
  heavy_check_mark: icons.checkmark,
  ballot_box_with_check: icons.checkmark,
  check: icons.checkmark,

  x: icons.error,
  heavy_multiplication_x: icons.error,
  negative_squared_cross_mark: icons.error,
  cross_mark: icons.error,

  warning: icons.warning,

  question: icons.help,
  grey_question: icons.help,
  question_mark: icons.help,
  exclamation: icons.warning,
  heavy_exclamation_mark: icons.warning,
  grey_exclamation: icons.warning,
  bangbang: icons.warning,
  interrobang: icons.warning,

  arrow_right: icons.arrow,
  arrow_up: icons.scrollUp,
  arrow_down: icons.scrollDown,

  rocket: icons.rocket,
  gear: icons.gear,
  wrench: icons.gear,
  tada: icons.party,
  sparkles: icons.party,
  bulb: icons.lightbulb,
  light_bulb: icons.lightbulb,
  mag: icons.search,
  mag_right: icons.search,
  package: icons.package,
  robot: icons.robot,
  earth_americas: icons.globe,
  earth_africa: icons.globe,
  earth_asia: icons.globe,
  globe_with_meridians: icons.globe,
  zap: icons.bolt,
  high_voltage: icons.bolt,
  chart_with_upwards_trend: icons.chart,
  bar_chart: icons.chart,
  clock: icons.clock,
  alarm_clock: icons.clock,
  hourglass: icons.clock,
  hourglass_flowing_sand: icons.clock,
  memo: icons.log,
  pencil: icons.log,
  clipboard: icons.log,
  page_facing_up: icons.log,
  brain: icons.brain,
  test_tube: icons.flask,
  alembic: icons.flask,
  octocat: icons.github,
  octopus: icons.github,
  mortar_board: icons.graduationCap,
  graduation_cap: icons.graduationCap,

  wastebasket: icons.trash,
  put_litter_in_its_place: icons.trash,
};

/**
 * Matches `:shortcode:` sequences where the shortcode starts with a letter and
 * contains letters, digits, `_`, `+`, or `-`. Starting with a letter prevents
 * matching things like `12:30:15` or `1:2:3`.
 */
const SHORTCODE_PATTERN = /:([a-z][a-z0-9_+-]*):/g;

/**
 * Replaces known GitHub emoji shortcodes in `text` with their mapped icons.
 * Unknown shortcodes are left alone so nothing useful is silently destroyed.
 */
export const replaceGithubEmojis = (text: string): string => {
  if (!text) return text;

  return text.replace(SHORTCODE_PATTERN, (match, name: string) => GITHUB_EMOJI_MAP[name] ?? match);
};
