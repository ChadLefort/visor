import type { SettingsValues } from '@visor/shared/settings/settings';

import type { Application } from '~/server/runtime/application';

import type { demoArguments } from '../arguments';
import { COUNCIL_STORY } from '../council/council-story';
import { E2E_STORY } from '../e2e-tests/e2e-tests';
import { MAC_MINI, PEER } from '../linked';
import { NEEDS_STORY } from '../needs/needs-story';
import { openDayStory } from '../open-day/open-day-story';
import {
  OPEN_TICKET,
  OPEN_TICKET_BOARD,
  OPEN_TICKET_CARDS,
  OPEN_TICKET_FILES,
} from '../open-ticket';
import { CHAMBERS, favicon, TURRETS } from '../projects/project-looks';
import type { PlayCommand } from '../sealed';
import { SIDEBAR_STORY } from '../sidebar/sidebar-story';
import { splitPartsStory } from '../split-parts/split-parts-story';
import { VM_STORY } from '../vm-chat/vm-chat-story';
import { TURRET_FILES } from '../workspace';
import type { Files, Story } from './story';

const OPEN_TICKET_STORY: Story = {
  files: OPEN_TICKET_FILES,
  cards: OPEN_TICKET_CARDS,
  settings: { jiraBoard: OPEN_TICKET_BOARD },
  runs: (key) => key !== OPEN_TICKET,
};

type Flags = Pick<
  Extract<ReturnType<typeof demoArguments>, { help: false }>,
  | 'dev-servers'
  | 'open-ticket'
  | 'needs-story'
  | 'split-parts'
  | 'council-story'
  | 'e2e-tests'
  | 'vm-chat'
  | 'sidebar-story'
  | 'runs-story'
>;

export const demoStories = (flags: Flags, repository: string) => {
  const told: Story[] = [
    ...(flags['dev-servers'] ? [{ machines: [MAC_MINI] }] : []),
    ...(flags['open-ticket'] ? [OPEN_TICKET_STORY] : []),
    ...(flags['needs-story'] ? [NEEDS_STORY] : []),
    ...(flags['split-parts'] ? [splitPartsStory(repository)] : []),
    ...(flags['council-story'] ? [COUNCIL_STORY] : []),
    ...(flags['e2e-tests'] ? [E2E_STORY] : []),
    ...(flags['vm-chat'] ? [VM_STORY] : []),
    ...(flags['sidebar-story'] ? [SIDEBAR_STORY] : []),
    ...(flags['runs-story'] ? [openDayStory(repository)] : []),
  ];

  const machines = [PEER, ...told.flatMap((story) => story.machines ?? [])];
  const settings: Partial<SettingsValues> = {};

  const projects: Record<string, Files> = {
    [TURRETS]: { ...TURRET_FILES, ...favicon(TURRETS) },
  };

  for (const story of told) {
    Object.assign(settings, story.settings);

    for (const [name, files] of Object.entries(story.projects ?? {})) {
      projects[name] = { ...projects[name], ...files };
    }
  }

  return {
    files: {
      ...favicon(CHAMBERS),
      ...Object.fromEntries(told.flatMap((story) => Object.entries(story.files ?? {}))),
    },
    projects,
    settings,
    cards: told.flatMap((story) => story.cards ?? []),
    models: told.flatMap((story) => story.models ?? []),
    machines: [...new Map(machines.map((machine) => [machine.url, machine])).values()],
    reports: told.flatMap((story) => story.reports ?? []),
    replies: told.flatMap((story) => story.reply ?? []),
    play: (app: () => Application): PlayCommand => {
      const plays = told.flatMap((story) => story.play?.(app) ?? []);

      return (command, signal) => {
        for (const play of plays) {
          const played = play(command, signal);

          if (played) return played;
        }

        return undefined;
      };
    },
    runs: (key: string) => told.every((story) => story.runs?.(key) ?? true),
    seed: async (app: Application) => {
      for (const story of told) await story.seed?.(app, repository);
    },
    settle: async (app: Application) => {
      for (const story of told) await story.settle?.(app, repository);
    },
  };
};
