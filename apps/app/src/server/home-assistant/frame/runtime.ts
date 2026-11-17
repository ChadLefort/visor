import type { FrameListening } from '@visor/shared/frame';
import type { FrameIconName } from '@visor/shared/frame-icons';
import { WorkflowControlError } from '@visor/shared/responses';

import { machineTimeZone } from '@/server/chats/day-chats';

import { createHomeCamera } from '../camera';
import type { HomeAssistantClient } from '../client';
import type { HomeAssistantLive } from '../live';
import type { Voice } from '../voice';
import { createCameraEvents } from './camera-events';
import { createFrameForecast } from './forecast';
import { createFrameHistory } from './history';
import { createFrameHome } from './home';
import { createFrameVoice, idleSatellite } from './voice';

/**
 * Starts the first idle voice satellite listening, with its chime and no words, and sends what
 * the owner says next to `chat`, for the frame's conversation view. Home Assistant has no service
 * that stops a satellite mid-listen, so stopping only sends the next request back to the day's chat.
 */
const createFrameListen = (live: HomeAssistantLive, client: HomeAssistantClient, voice: Voice) => {
  // The follow each chat's listen set, so Stop listening takes it back.
  const follows = new Map<string, () => void>();

  const unlisten = (chat: string) => {
    follows.get(chat)?.();
    follows.delete(chat);
  };

  const listen = async (chat: string): Promise<FrameListening> => {
    const satellite = idleSatellite(live);

    if (!satellite)
      throw new WorkflowControlError('unavailable', 'No voice satellite is free to listen.');

    unlisten(chat);
    follows.set(chat, voice.follow(chat));

    try {
      await client.callService('assist_satellite', 'start_conversation', {
        entity_id: satellite.id,
        preannounce: true,
      });
    } catch {
      unlisten(chat);

      throw new WorkflowControlError('unavailable', `${satellite.name} couldn't start listening.`);
    }

    return { satellite: satellite.name };
  };

  return { listen, unlisten };
};

/**
 * Everything the frame reads from and does through Home Assistant, over one websocket: the Home
 * tab, the voice and weather views, the cards' graphs, the cameras and the conversation view's
 * listening. The frame's server takes it as it is; `voice` hears what Visor's voice route answers.
 */
export const openHomeAssistantFrame = ({
  live,
  client,
}: {
  live: HomeAssistantLive;
  client: HomeAssistantClient;
}) => {
  const voice = createFrameVoice({ live });
  const forecast = createFrameForecast({ live, timeZone: machineTimeZone });

  return {
    voice,
    forecast,
    /** The sources the frame's server reads, with the voice route the frame's listening goes to. */
    sources: (spoken: Voice) => ({
      home: (
        pinned: () => string[],
        areaIcons: () => Readonly<Record<string, FrameIconName>>,
        cameras: () => string[],
      ) => createFrameHome({ live, client, pinned, areaIcons, cameras }),
      voice: () => voice,
      forecast: () => forecast,
      history: (entities: () => string[]) => createFrameHistory({ live, entities }),
      camera: createHomeCamera({ live }),
      cameraEvents: (cards: Parameters<typeof createCameraEvents>[0]['cards']) =>
        createCameraEvents({ live, cards }),
      ...createFrameListen(live, client, spoken),
    }),
    close: () => {
      voice.close();
      forecast.close();
    },
  };
};
