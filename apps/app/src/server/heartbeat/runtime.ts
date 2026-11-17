import { isChat } from '@visor/shared/types';

import type { AutomaticRunGate } from '@/server/automation/gate';
import { type CalendarSourcesReader } from '@/server/calendar/sources';
import { startDailyChat } from '@/server/chats/daily';
import { type ChatTurnReader, waitForIdleChat } from '@/server/chats/read-turn';
import { readBoard } from '@/server/dashboard/board';
import { type DiscordService } from '@/server/discord/service';
import { type GithubPanel } from '@/server/github/panel';
import { type UnattendedAgent } from '@/server/models/unattended-model';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { type Engine } from '@/server/workflow/engine';

import { createCollector, homeCalendar } from './collect';
import { createHeartbeatTask } from './task';

/** The heartbeat's task, from where it reads, how it starts each day's chat and where it sends. */
export const createHeartbeat = (
  dependencies: {
    late: FeatureContext & { engine: () => Engine; discord: () => Pick<DiscordService, 'notify'> };
    github: Pick<GithubPanel, 'readPulls' | 'readPull'>;
    agent: UnattendedAgent;
    calendarSources: CalendarSourcesReader;
  },
  readTurn: ChatTurnReader,
  gate: AutomaticRunGate,
) => {
  const { late, github, agent } = dependencies;

  // The board with its stages named, since the heartbeat's report says them.
  const items = async () =>
    (await readBoard(late.harness(), late.root(), await late.engine().workflows())).items;

  return createHeartbeatTask({
    collect: createCollector({
      tickets: async () => (await items()).filter((item) => !isChat(item)),
      pulls: () => github.readPulls(),
      items,
      pull: (repository, number) => github.readPull(repository, number),
      // Of every calendar Visor reads, the heartbeat watches Home Assistant's.
      calendar: homeCalendar(dependencies.calendarSources),
    }),
    // Each day's checks share one chat without a project, so it has the persona, memory and the day.
    // A model it can no longer run falls back to the default, and the day's chat says so.
    startChat: async (chat, day, content, settings, owner) => {
      const chosen = await agent(
        { source: 'heartbeat', label: 'Heartbeat', view: 'heartbeat' },
        settings.model,
        settings.fast,
      );

      return startDailyChat(
        late.engine(),
        {
          key: chat,
          name: 'Heartbeat',
          day,
          description: chosen.note ? `${chosen.note}\n\n${content}` : content,
          agent: chosen.agent,
          origin: 'heartbeat',
        },
        owner,
      );
    },
    message: (chat, content, requestId) =>
      late.engine().message(chat, content, 'followUp', requestId, []),
    handOff: (key, content, pull, requestId) =>
      late.engine().handOff(key, content, pull, requestId),
    readTurn,
    waitForIdle: (...wait) => waitForIdleChat(late.engine(), ...wait),
    gate,
    // Discord is the only channel so far; the settings name it so others can join.
    send: (chat, text) => late.discord().notify(chat, text),
  });
};
