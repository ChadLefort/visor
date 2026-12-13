import { expect, it } from 'bun:test';
import { join } from 'node:path';

// oxlint-disable-next-line no-restricted-syntax -- Compared with the default, never written to.
import { getAgentDir } from '@earendil-works/pi-coding-agent';

import { piAgentDir } from '~/server/runtime/home';
import { defaultSettings, parseSettings } from '~/server/settings/settings';

it('saves instances, with optional colors and icons', () => {
  const instances = [
    { name: 'Tower', url: 'https://visor-tower.example.com', color: '#4ec9b0', icon: 'ubuntu' },
    { name: 'Visor', url: 'https://pi.example.com', icon: 'linux' },
    { name: 'A,B=C', url: 'https://pi.test' },
  ] as const;

  expect(parseSettings({ ...defaultSettings(), instances }).instances).toEqual([...instances]);
  expect(() =>
    parseSettings({
      ...defaultSettings(),
      instances: [{ name: 'Tower', url: 'https://visor-tower.example.com', icon: 'beos' }],
    }),
  ).toThrow();
});

it("saves each calendar's own color and icon, and refuses ones it doesn't know", () => {
  expect(defaultSettings()).not.toHaveProperty('calendarStyles');

  const styles = {
    'home-assistant:calendar.work': { color: 'green', icon: 'briefcase' },
    'google:owner@example.com': { icon: 'cake' },
  } as const;

  expect(parseSettings({ ...defaultSettings(), calendarStyles: styles }).calendarStyles).toEqual(
    styles,
  );
  expect(() =>
    parseSettings({ ...defaultSettings(), calendarStyles: { work: { color: '#ff0000' } } }),
  ).toThrow();
});

it('keeps bot chats 2 days and project chats 30 by default, 0 for good, and saves both', () => {
  expect(defaultSettings()).toMatchObject({
    botChatRetentionDays: 2,
    projectChatRetentionDays: 30,
  });

  const saved = parseSettings({ ...defaultSettings(), botChatRetentionDays: 1 });

  expect(saved.botChatRetentionDays).toBe(1);
  expect(parseSettings({ ...defaultSettings(), projectChatRetentionDays: 0 })).toMatchObject({
    projectChatRetentionDays: 0,
  });
  expect(() => parseSettings({ ...defaultSettings(), botChatRetentionDays: 4000 })).toThrow();
  expect(() => parseSettings({ ...defaultSettings(), projectChatRetentionDays: 1.5 })).toThrow();
});

it('defaults agents to Pi global agents and matches Pi agent directory resolution', () => {
  expect(defaultSettings().agentsRoot).toBe(join(getAgentDir(), 'agents'));
  expect(parseSettings({ agentsRoot: '/fixture/agents' }).agentsRoot).toBe('/fixture/agents');
  expect(() => parseSettings({ agentsRoot: 'relative/agents' })).toThrow();

  const previous = process.env.PI_CODING_AGENT_DIR;

  try {
    for (const value of [undefined, '~', '~/custom-pi', '/tmp/pi-agent']) {
      if (value === undefined) delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = value;

      expect(piAgentDir()).toBe(getAgentDir());
    }
  } finally {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
});
