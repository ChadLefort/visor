import type { AutomaticRunGate } from '~/server/automation/gate';
import type { CalendarSourcesReader } from '~/server/calendar/sources';
import { startDailyChat } from '~/server/chats/daily';
import { idleChatWait } from '~/server/chats/read-turn';
import type { ChatTurnReader } from '~/server/chats/read-turn';
import { readBoard } from '~/server/dashboard/board';
import type { DiscordService } from '~/server/discord/service';
import type { GithubPanel } from '~/server/github/panel';
import type { UnattendedAgent } from '~/server/models/unattended-model';
import type { FeatureContext } from '~/server/runtime/feature-context';
import type { VmVisors } from '~/server/vm-visors/service';
import type { Engine } from '~/server/workflow/engine';

import { createCollector, homeCalendar } from './collect';
import { createHeartbeatTask } from './task';

export const createHeartbeat = (
  dependencies: {
    late: FeatureContext & {
      engine: () => Engine;
      discord: () => Pick<DiscordService, 'notify'>;
      vmVisors: () => Pick<VmVisors, 'tickets'>;
    };
    github: Pick<GithubPanel, 'readPulls' | 'readPull'>;
    agent: UnattendedAgent;
    calendarSources: CalendarSourcesReader;
  },
  readTurn: ChatTurnReader,
  gate: AutomaticRunGate,
) => {
  const { late, github, agent } = dependencies;

  const items = async () => {
    const { items: here } = await readBoard(
      late.harness(),
      late.root(),
      await late.engine().workflows(),
    );

    return [...here, ...(await late.vmVisors().tickets.withPulls())];
  };

  return createHeartbeatTask({
    collect: createCollector({
      pulls: () => github.readPulls(),
      items,
      pull: (repository, number) => github.readPull({ repository, number }),
      calendar: homeCalendar(dependencies.calendarSources),
    }),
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
    handOff: async (key, content, pull, requestId) => {
      const { tickets } = late.vmVisors();
      const to = (await tickets.grantOf(key)) ? tickets : late.engine();

      return to.handOff(key, content, pull, requestId);
    },
    readTurn,
    waitForIdle: idleChatWait(late),
    gate,
    send: (chat, text) => late.discord().notify(chat, text),
  });
};
