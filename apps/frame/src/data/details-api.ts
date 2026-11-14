import {
  type FrameChat,
  FrameChatSchema,
  type FrameListening,
  FrameListeningSchema,
  framePath,
} from '@visor/shared/frame';
import {
  type FrameMediaQueue,
  FrameMediaQueueSchema,
  type FrameSensorDays,
  type FrameSensorHistory,
  FrameSensorHistorySchema,
} from '@visor/shared/frame-devices';
import { type FrameVacuumMap, FrameVacuumMapSchema } from '@visor/shared/frame-vacuum';

import { FrameRequestError, post } from './api';
import { read } from './read';

// What only the dashboard asks for, kept out of `api.ts`, which the idle page loads first.

/** A pinned vacuum's map, as Visor draws it from Home Assistant's. */
export const fetchVacuumMap = (id: string, signal: AbortSignal) =>
  read<FrameVacuumMap>(framePath('vacuumMap', { id }), FrameVacuumMapSchema, signal);

/** A chat Today lists, read-only, as Visor sends it to the frame. */
export const fetchChat = (key: string, signal: AbortSignal) =>
  read<FrameChat>(framePath('chat', { key }), FrameChatSchema, signal);

/** A pinned sensor's last 7 or 30 days, for its view. */
export const fetchSensorRange = (id: string, days: FrameSensorDays, signal: AbortSignal) =>
  read<FrameSensorHistory>(
    framePath('sensorRange', { id, days: String(days) }),
    FrameSensorHistorySchema,
    signal,
  );

/** What a pinned speaker plays next, when Home Assistant says. */
export const fetchMediaQueue = (id: string, signal: AbortSignal) =>
  read<FrameMediaQueue>(framePath('mediaQueue', { id }), FrameMediaQueueSchema, signal);

/** A pinned speaker's artwork, by the version its entity names. */
export const mediaArtUrl = (id: string, version: string) => framePath('mediaArt', { id, version });

export const setTodoDone = (id: string, done: boolean) => post(framePath('todo', { id }), { done });

export const doNeed = (id: string, action: string) => post(framePath('need', { id }), { action });

/** Starts a voice satellite listening; what it hears next goes to the chat. */
export const listenForChat = async (key: string): Promise<FrameListening> => {
  const response = await post(framePath('chatListen', { key }), {});
  const result = FrameListeningSchema.safeParse(await response.json().catch(() => undefined));

  if (!result.success) throw new FrameRequestError(response.status);

  return result.data;
};

/** Sends what a satellite hears next back to the day's chat, as Stop listening does. */
export const stopListening = (key: string) => post(framePath('chatStop', { key }), {});
