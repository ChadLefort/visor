/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { renderComponent } from '@visor/testing/render.fixture';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import { CalendarSettingsFixture } from './CalendarSettings.fixture';
import { calendarsFixture } from './fixtures.test-utils';
import { renderSettings } from './settings-page.fixture';
import { fakeSettings } from './settings-server.fixture';

const openCalendars = async () => {
  let latest: SettingsValues | undefined;

  const view = renderComponent(
    <CalendarSettingsFixture
      onValue={(value) => {
        latest = value;
      }}
    />,
    {
      wrapper: PreferencesProvider,
      handleRequest: (request) =>
        new URL(request.url).pathname === '/api/calendar/calendars'
          ? Response.json(calendarsFixture)
          : undefined,
    },
  );

  await waitFor(() =>
    expect(document.querySelector('.calendar-settings-group:not([aria-busy])')).not.toBeNull(),
  );

  const value = () => {
    if (!latest) throw new Error('The draft never reported its value.');

    return latest;
  };

  return { ...view, value };
};

const groups = () => [...document.querySelectorAll<HTMLElement>('.calendar-settings-group')];

const calendarSwitch = (name: string) => {
  const input = [...document.querySelectorAll('.calendar-settings-group label')]
    .find((label) => label.textContent?.startsWith(name))
    ?.querySelector('input');

  if (!input) throw new Error(`${name}'s switch is missing.`);

  return input;
};

test('each Show switch saves as it flips, and a source off keeps its calendars’ own choices', async () => {
  const settings = fakeSettings();

  const { user } = await renderSettings('/settings/calendars', (request) =>
    new URL(request.url).pathname === '/api/calendar/calendars'
      ? Response.json(calendarsFixture)
      : settings.handleRequest(request),
  );

  const hidden = () => settings.snapshot().settings.hiddenCalendars;

  await waitFor(() =>
    expect(document.querySelector('.calendar-settings-group:not([aria-busy])')).not.toBeNull(),
  );

  await user.click(calendarSwitch('Cave'));
  await waitFor(() => expect(hidden()).toEqual(['google:owner@example.com']));
  await user.click(calendarSwitch('Cave'));
  await waitFor(() => expect(hidden()).toBeUndefined());

  const homeAssistant = () => screen.getByRole('switch', { name: 'Show Home Assistant calendars' });

  await user.click(calendarSwitch('Family'));
  await waitFor(() => expect(hidden()).toEqual(['home-assistant:calendar.family']));
  await user.click(homeAssistant());
  await waitFor(() =>
    expect(hidden()).toEqual(['home-assistant:calendar.family', 'home-assistant']),
  );
  expect(
    groups()
      .find((group) => group.querySelector('h3')?.textContent === 'Home Assistant')
      ?.querySelector<HTMLInputElement>('ul input')?.disabled,
  ).toBe(true);
  await user.click(homeAssistant());
  await waitFor(() => expect(hidden()).toEqual(['home-assistant:calendar.family']));
  expect(calendarSwitch('Family').checked).toBe(false);
  expect(document.querySelector('.settings-save')).toBeNull();
});

test('Calendars lists each source’s calendars with a Show switch, and where new events go', async () => {
  const { aria, value } = await openCalendars();

  expect(
    groups().map((group) => [
      group.querySelector('h3')?.textContent ?? null,
      [...group.querySelectorAll('.settings-switch-label')].map((label) => label.textContent),
    ]),
  ).toEqual([
    [null, ['Visor']],
    ['Home Assistant', ['Family']],
    ['Google', ['AgentVisor can add events', 'CaveRead-only']],
  ]);
  expect(document.body.textContent).toContain("Couldn't read Work from Home Assistant.");

  const select = aria.createTester('Select', {
    root:
      screen.getByText('New events go to').closest<HTMLElement>('[data-setting-id]') ??
      document.body,
    interactionType: 'mouse',
  });

  await select.open();
  expect(select.getOptions().map((option) => option.textContent)).toEqual(['Visor', 'Agent']);
  await select.toggleOptionSelection({ option: 'Agent' });
  await waitFor(() => expect(value().newEventCalendar).toBe('google:agent@example.com'));
  await select.toggleOptionSelection({ option: 'Visor' });
  await waitFor(() => expect(value().newEventCalendar).toBeUndefined());
});

test('each other calendar takes its own color and icon, and Default hands them back to Visor', async () => {
  const { user, value } = await openCalendars();

  const choose = async (button: string, option: string) => {
    await user.click(screen.getByRole('button', { name: new RegExp(`^${button}`) }));
    await user.click(await screen.findByRole('radio', { name: option }));
  };

  expect(
    [...document.querySelectorAll('.calendar-style-picker button')].map((button) =>
      button.getAttribute('aria-label'),
    ),
  ).toEqual([
    'Color for Family: Default',
    'Icon for Family: Default',
    'Color for Agent: Default',
    'Icon for Agent: Default',
    'Color for Cave: Default',
    'Icon for Cave: Default',
  ]);
  expect(
    document.querySelector('button[aria-label^="Icon for Family"] svg.lucide-users'),
  ).not.toBeNull();

  await choose('Color for Family', 'Green');
  await waitFor(() =>
    expect(JSON.stringify(value().calendarStyles)).toBe(
      '{"home-assistant:calendar.family":{"color":"green"}}',
    ),
  );
  await user.keyboard('{Escape}');
  await choose('Icon for Family', 'Travel');
  await waitFor(() =>
    expect(JSON.stringify(value().calendarStyles)).toBe(
      '{"home-assistant:calendar.family":{"color":"green","icon":"plane"}}',
    ),
  );
  await user.keyboard('{Escape}');
  await choose('Color for Family', 'Default');
  await waitFor(() =>
    expect(JSON.stringify(value().calendarStyles)).toBe(
      '{"home-assistant:calendar.family":{"icon":"plane"}}',
    ),
  );
  await user.keyboard('{Escape}');
  await choose('Icon for Family', 'Default');
  await waitFor(() => expect(value().calendarStyles).toBeUndefined());
});
