import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { configure } from '@earendil-works/pi-durable';
import {
  type HomeAssistantUpdate,
  VOICE_PE_RING_DEFAULT,
} from '@visor/shared/integrations/home-assistant';
import { WorkflowControlError } from '@visor/shared/responses';
import { type AgentSettings } from '@visor/shared/types';

import { readActiveTheme } from '@/server/appearance/appearance';
import type { OwnerPrincipal } from '@/server/auth/principal';
import { startDailyChat } from '@/server/chats/daily';
import type { ChatTurn } from '@/server/chats/turn';
import { type HomeAssistantClient } from '@/server/home-assistant/client';
import { type HomeAssistantConfigStore } from '@/server/home-assistant/config';
import { createForecastLease } from '@/server/home-assistant/frame/forecast-lease';
import { openHomeAssistantFrame } from '@/server/home-assistant/frame/runtime';
import { createHomeAssistantLive, type HomeAssistantLive } from '@/server/home-assistant/live';
import { createHomeAssistantService, type LanAddress } from '@/server/home-assistant/service';
import { createVoice, type HeardRequest } from '@/server/home-assistant/voice';
import { createVoicePeSync } from '@/server/home-assistant/voice-pe';
import { createHomeWeather } from '@/server/home-assistant/weather';
import { type ApplicationModelState } from '@/server/models/application-models';
import { FastDoc } from '@/server/models/fast-mode';
import { requireAgentSettings } from '@/server/models/ticket-agent-settings';
import { type UnattendedAgent } from '@/server/models/unattended-model';
import type { FeatureContext } from '@/server/runtime/feature-context';
import type { SettingsRepository } from '@/server/settings/repository';
import { type Engine } from '@/server/workflow/engine';

const context = BACKGROUND_CONTEXT;

type VoiceAgent = () => Promise<{ agent: AgentSettings; note?: string }>;

// Voice is chosen ahead like a cron's model, so one that can't run falls back the same way.
const createVoiceAgent =
  (config: HomeAssistantConfigStore, agent: UnattendedAgent): VoiceAgent =>
  async () => {
    const { model, fast } = await config.read();

    return agent({ source: 'voice', label: 'Voice', view: 'voice' }, model, fast === true);
  };

const startVoiceChat =
  (engine: Engine, voiceAgent: VoiceAgent, owner?: OwnerPrincipal) =>
  async (key: string, { text, asides }: HeardRequest, day: string) => {
    if (!owner) throw new WorkflowControlError('unavailable', 'Sign in to Visor first.');

    const { agent, note } = await voiceAgent();

    await startDailyChat(
      engine,
      {
        key,
        name: 'Home Assistant',
        day,
        description: note ? `${note}\n\n${text}` : text,
        sendNote: { asides },
        agent,
        origin: 'voice',
      },
      owner,
    );
  };

const applyVoiceAgent = async (
  chat: string | undefined,
  engine: Engine,
  voiceAgent: VoiceAgent,
) => {
  const conversation =
    chat &&
    (await engine
      .conversationFor(chat)
      .catch(() => /* A deleted voice chat has no agent settings to update. */ undefined));

  if (!conversation) return;

  const { agent } = await voiceAgent();

  await conversation.commit(async (tx) => {
    await configure(tx, conversation.id, {
      model: { provider: agent.provider, modelId: agent.modelId },
      thinkingLevel: agent.thinkingLevel,
    });
    (await tx.doc(FastDoc, conversation.id)).on = agent.fast === true;
  }, context);
};

// Voice PE light rings follow the active theme while the owner has it on under Connectors.
const openVoicePe = (
  appearance: SettingsRepository['appearance'],
  live: HomeAssistantLive,
  client: HomeAssistantClient,
  config: HomeAssistantConfigStore,
) =>
  createVoicePeSync({
    live,
    client,
    ring: async () => (await config.read()).voicePe ?? VOICE_PE_RING_DEFAULT,
    tokens: async () => (await readActiveTheme(appearance)).tokens,
    watchTheme: appearance.watch,
  });

// Home Assistant's chats come one a day, on the model chosen for them under Connectors.
export const openHomeAssistant = (
  dependencies: FeatureContext & {
    engine: Engine;
    modelState: ApplicationModelState;
    /** The model a voice chat starts on, falling back to the default when its own can't run. */
    agent: UnattendedAgent;
    config: HomeAssistantConfigStore;
    client: HomeAssistantClient;
    readTurn: (chat: string) => Promise<ChatTurn>;
    owner?: OwnerPrincipal;
    lanAddress?: () => LanAddress | undefined;
    changed: () => void;
    /** The owner's appearance, whose theme Voice PE light rings follow. */
    appearance: SettingsRepository['appearance'];
  },
) => {
  const { engine, modelState, config } = dependencies;
  const voiceAgent = createVoiceAgent(config, dependencies.agent);
  const live = createHomeAssistantLive({ config: config.read });
  const frame = openHomeAssistantFrame({ live, client: dependencies.client });
  const voicePe = openVoicePe(dependencies.appearance, live, dependencies.client, config);

  const voice = createVoice({
    harness: dependencies.harness,
    root: dependencies.root,
    startChat: startVoiceChat(engine, voiceAgent, dependencies.owner),
    message: (chat, { text, asides }, requestId, mode = 'followUp') =>
      engine.message(chat, text, mode, requestId, [], { asides }),
    readTurn: dependencies.readTurn,
    context: dependencies.context,
    onExchange: frame.voice.exchange,
  });

  const service = createHomeAssistantService({
    config,
    client: dependencies.client,
    voice,
    address: () => dependencies.lanAddress?.(),
    checkModel: (model) => requireAgentSettings(modelState, model),
    applyAgent: async () => applyVoiceAgent(await voice.today(), engine, voiceAgent),
  });

  const weather = createHomeWeather(dependencies.client);

  const forecast = createForecastLease({
    forecast: frame.forecast,
    configured: () => dependencies.client.configured(),
  });

  return {
    ...service,
    start: async () => {
      await service.start();
      await voicePe.refresh();
    },
    weather,
    /** The weather now with its hours and days, for Home; null while Home Assistant isn't set up. */
    forecast: forecast.read,
    /** What the frame reads from and does through Home Assistant. */
    frame: frame.sources(voice),
    save: async (input: HomeAssistantUpdate) => {
      const { url } = await config.read();

      // Only a new address or token starts the websocket over, so the frame's Home tab stays up.
      const reconnect =
        url !== input.url || input.token !== undefined || input.removeToken === true;

      const view = await service.save(input);

      weather.clear();

      if (reconnect) live.reload();

      await voicePe.refresh();
      dependencies.changed();

      return view;
    },
    close: () => {
      voicePe.close();
      forecast.close();
      frame.close();
      live.close();
    },
  };
};

export type HomeAssistant = ReturnType<typeof openHomeAssistant>;
