import type { Locator, Page } from '@playwright/test';
import type { FrameForecast } from '@visor/shared/frame';
import { FRAME_WEATHER_COLORS } from '@visor/shared/frame-weather-colors';

import { expect, FRAME_SCREEN, photoShown, test } from '../testing/frame.fixture';
import { fixtureTheme, fixtureWeather } from '../testing/sections.fixture';

// Mid-afternoon in the page's zone, so Today and the hours never straddle a midnight.
const NOW = Date.parse('2026-11-11T15:00:00Z');

test.use({ ...FRAME_SCREEN, now: NOW });

const openWeather = async (page: Page) => {
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
  await page.getByRole('button', { name: 'Weather' }).tap();
  await expect(page.getByRole('button', { name: 'Weather' })).toHaveAttribute(
    'aria-current',
    'page',
  );
};

const style = (locator: Locator, property: 'color' | 'backgroundColor') =>
  locator.evaluate((element, name) => getComputedStyle(element)[name], property);

const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16)).join(', ')})`;

test('shows now, the next 12 hours and 7 days, with nothing moving', async ({
  page,
  openFrame,
}) => {
  await openFrame();
  await openWeather(page);

  const now = page.getByRole('region', { name: 'Now' });

  await expect(now.getByText('48°', { exact: true })).toBeVisible();
  // Its sky stands in for the icon, the condition under the temperature.
  await expect(now.locator('.weather-sky')).toContainText('Partly cloudy');
  await expect(now.getByText('Feels like 44°')).toBeVisible();
  await expect(now.getByText('H 54° · L 39°')).toBeVisible();
  await expect(now.getByText(/^Rain likely from \d{1,2} (AM|PM)$/)).toBeVisible();
  await expect(now.getByText('8 mph NW')).toBeVisible();
  await expect(now.getByText('62%')).toBeVisible();
  await expect(now.getByText('2, low')).toBeVisible();
  // Its readings sit on the card itself, with no box around each.
  expect(await style(now.locator('.weather-reading').first(), 'backgroundColor')).toBe(
    'rgba(0, 0, 0, 0)',
  );

  const hours = page.getByRole('region', { name: 'Next 12 hours' });

  await expect(hours.getByText('Now', { exact: true })).toBeVisible();
  await expect(hours.locator('.weather-hour')).toHaveCount(12);
  await expect(hours.locator('.weather-hour').first()).toContainText('48°');
  await expect(hours.getByText(/^Sunrise \d{1,2}:\d{2} (AM|PM)$/)).toBeVisible();

  const days = page.getByRole('region', { name: '7 days' });

  await expect(days.locator('.weather-day')).toHaveCount(7);
  // All seven fit at the frame's 800 high, with nothing to scroll.
  expect(await days.evaluate((card) => card.scrollHeight <= card.clientHeight)).toBe(true);
  await expect(days.locator('.weather-day').first()).toContainText('Today');
  await expect(days.locator('.weather-dot')).toHaveCount(1);
  await expect(days.locator('.weather-day').first().locator('.weather-dot')).toHaveCount(1);

  // Static: no animation, no transition running on the tab.
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test('reads a Celsius forecast in its own units', async ({
  page,
  frame,
  openFrame,
  timezoneId,
}) => {
  await openFrame();
  frame.push('weather', fixtureWeather(NOW, '°C', timezoneId));
  await openWeather(page);

  const now = page.getByRole('region', { name: 'Now' });

  await expect(now.getByText('9°', { exact: true })).toBeVisible();
  await expect(now.getByText('Feels like 7°')).toBeVisible();
  await expect(now.getByText('H 12° · L 4°')).toBeVisible();
  await expect(now.getByText('13 km/h NW')).toBeVisible();
});

test('says calmly when there is no weather, or only part of it', async ({
  page,
  frame,
  openFrame,
  timezoneId,
}) => {
  await openFrame();
  frame.push('weather', { hourly: [], daily: [] });
  await openWeather(page);

  // Each of the tab's three cards says so.
  await expect(page.getByRole('heading', { name: 'No weather yet' })).toHaveCount(3);
  await expect(
    page.getByText('It shows here once Home Assistant has a weather entity.').first(),
  ).toBeVisible();

  // Only the week: the rest says what's missing, and no tile shows without its reading.
  const { daily } = fixtureWeather(NOW, '°F', timezoneId);

  frame.push('weather', { hourly: [], daily });
  await expect(page.getByText("Home Assistant isn't sending the conditions now.")).toBeVisible();
  await expect(page.getByText('No hourly forecast from Home Assistant.')).toBeVisible();
  await expect(page.locator('.weather-day')).toHaveCount(7);
  await expect(page.locator('.weather-dot')).toHaveCount(0);
  await expect(page.getByText('Wind', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/^Sunrise/)).toHaveCount(0);
});

test('follows a light theme, with rain in its cyan', async ({ page, frame, openFrame }) => {
  await openFrame();
  await openWeather(page);

  const theme = fixtureTheme('github-light');

  frame.push('theme', theme);

  const card = page.getByRole('region', { name: 'Now' });

  await expect.poll(() => style(card, 'backgroundColor')).toBe(rgb(theme.tokens.panel ?? ''));
  expect(
    await style(
      page.getByRole('region', { name: 'Next 12 hours' }).locator('.is-rain').first(),
      'color',
    ),
  ).toBe(rgb(theme.tokens.cyan ?? ''));
  // The words on the sky keep its own colors in any theme, rain in its light cyan.
  expect(await style(page.locator('.weather-now-temperature'), 'color')).toBe(rgb('#f4f5f7'));
  expect(await style(page.locator('.weather-sky-rain'), 'color')).toBe(rgb('#9cdcfd'));
  expect(await style(page.locator('.weather-range').first(), 'backgroundColor')).toBe(
    rgb(theme.tokens.muted ?? ''),
  );
});

test('draws the weather in its own colors, each part of an icon in its own', async ({
  page,
  frame,
  openFrame,
}) => {
  await openFrame();
  await openWeather(page);

  const hours = page.getByRole('region', { name: 'Next 12 hours' });
  const days = page.getByRole('region', { name: '7 days' });
  const partly = hours.getByRole('img', { name: 'Partly cloudy' }).first();
  const rain = days.getByRole('img', { name: 'Rain' }).first();

  const stroke = (icon: typeof partly, selector: string) =>
    icon
      .locator(selector)
      .first()
      .evaluate((part) => getComputedStyle(part).stroke);

  // A yellow sun and a grey cloud; a grey cloud and blue drops.
  expect(await stroke(partly, '.icon-sun')).toBe(rgb(FRAME_WEATHER_COLORS.sun));
  expect(await stroke(partly, '.icon-cloud')).toBe(rgb(FRAME_WEATHER_COLORS.cloud));
  expect(await stroke(rain, '.icon-cloud')).toBe(rgb(FRAME_WEATHER_COLORS.cloud));
  expect(await stroke(rain, '.icon-rain')).toBe(rgb(FRAME_WEATHER_COLORS.rain));

  expect(await style(days.getByRole('img', { name: 'Sunny' }).first(), 'color')).toBe(
    rgb(FRAME_WEATHER_COLORS.sun),
  );

  // Behind the temperature, partly cloudy's sky by day, and the night's after the sun sets.
  const sky = page.getByRole('region', { name: 'Now' }).locator('.weather-sky');

  expect(await style(sky, 'backgroundColor')).toBe(rgb('#33507a'));

  const weather = frame.section('weather') as FrameForecast;
  const hour = 3_600_000;

  frame.push('weather', {
    ...weather,
    sunrise: new Date(NOW + 8 * hour).toISOString(),
    sunset: new Date(NOW + 20 * hour).toISOString(),
  });
  await expect.poll(() => style(sky, 'backgroundColor')).toBe(rgb('#1a2238'));
});
