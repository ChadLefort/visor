import type { SettingsValues } from '@visor/shared/settings/settings';

import type { Application } from '~/server/runtime/application';

import type { demoArguments } from '../arguments';
import { COUNCIL_STORY } from '../council/council-story';
import { END_TO_END_STORY } from '../end-to-end/end-to-end-tests';
import { MAC_MINI, PEER } from '../linked';
import { NEEDS_STORY } from '../needs/needs-story';
import {
  OPEN_TICKET,
  OPEN_TICKET_BOARD,
  OPEN_TICKET_CARDS,
  OPEN_TICKET_FILES,
} from '../open-ticket';
import { splitPartsStory } from '../split-parts/split-parts-story';
import { VM_STORY } from '../vm-chat/vm-chat-story';
import type { Story } from './story';

const OPEN_TICKET_STORY: Story = {
  files: OPEN_TICKET_FILES,
  cards: OPEN_TICKET_CARDS,
  settings: { jiraBoard: OPEN_TICKET_BOARD },
  runs: (key) => key !== OPEN_TICKET,
};

type Flags = Pick<
  Extract<ReturnType<typeof demoArguments>, { help: false }>,
  | 'devServers'
  | 'openTicket'
  | 'needsStory'
  | 'splitParts'
  | 'councilStory'
  | 'endToEndTests'
  | 'vmChat'
>;

export const demoStories = (flags: Flags, repository: string) => {
  const told: Story[] = [
    ...(flags.devServers ? [{ machines: [MAC_MINI] }] : []),
    ...(flags.openTicket ? [OPEN_TICKET_STORY] : []),
    ...(flags.needsStory ? [NEEDS_STORY] : []),
    ...(flags.splitParts ? [splitPartsStory(repository)] : []),
    ...(flags.councilStory ? [COUNCIL_STORY] : []),
    ...(flags.endToEndTests ? [END_TO_END_STORY] : []),
    ...(flags.vmChat ? [VM_STORY] : []),
  ];

  const machines = [PEER, ...told.flatMap((story) => story.machines ?? [])];
  const settings: Partial<SettingsValues> = {};

  for (const story of told) Object.assign(settings, story.settings);

  return {
    files: Object.fromEntries(told.flatMap((story) => Object.entries(story.files ?? {}))),
    settings,
    cards: told.flatMap((story) => story.cards ?? []),
    models: told.flatMap((story) => story.models ?? []),
    machines: [...new Map(machines.map((machine) => [machine.url, machine])).values()],
    reports: told.flatMap((story) => story.reports ?? []),
    replies: told.flatMap((story) => story.reply ?? []),
    play: told.find((story) => story.play)?.play,
    runs: (key: string) => told.every((story) => story.runs?.(key) ?? true),
    seed: async (app: Application) => {
      for (const story of told) await story.seed?.(app, repository);
    },
    settle: async (app: Application) => {
      for (const story of told) await story.settle?.(app);
    },
  };
};
