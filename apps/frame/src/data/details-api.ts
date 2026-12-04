import { FrameChatSchema, FrameListeningSchema, framePath } from '@visor/shared/frame/frame';
import type { FrameChat, FrameListening } from '@visor/shared/frame/frame';
import { FrameMediaQueueSchema, FrameSensorHistorySchema } from '@visor/shared/frame/frame-devices';
import type {
  FrameMediaQueue,
  FrameSensorDays,
  FrameSensorHistory,
} from '@visor/shared/frame/frame-devices';
import { FrameVacuumMapSchema } from '@visor/shared/frame/frame-vacuum';
import type { FrameVacuumMap } from '@visor/shared/frame/frame-vacuum';

import { FrameRequestError, post, sendJson } from './api';
import { read } from './read';

// What only the dashboard asks for, kept out of `api.ts`, which the idle page loads first.

export const fetchVacuumMap = (id: string, signal: AbortSignal) =>
  read<FrameVacuumMap>(framePath('vacuumMap', { id }), FrameVacuumMapSchema, signal);

export const fetchChat = (key: string, signal: AbortSignal) =>
  read<FrameChat>(framePath('chat', { key }), FrameChatSchema, signal);

export const fetchSensorRange = (id: string, days: FrameSensorDays, signal: AbortSignal) =>
  read<FrameSensorHistory>(
    framePath('sensorRange', { id, days: String(days) }),
    FrameSensorHistorySchema,
    signal,
  );

export const fetchMediaQueue = (id: string, signal: AbortSignal) =>
  read<FrameMediaQueue>(framePath('mediaQueue', { id }), FrameMediaQueueSchema, signal);

export const mediaArtUrl = (id: string, version: string) => framePath('mediaArt', { id, version });

export const setTodoDone = (id: string, done: boolean) =>
  sendJson(framePath('todo', { id }), { done });

export const doNeed = (id: string, action: string) =>
  sendJson(framePath('need', { id }), { action });

export const listenForChat = async (key: string): Promise<FrameListening> => {
  const response = await post(framePath('chatListen', { key }), {});
  const result = FrameListeningSchema.safeParse(await response.json().catch(() => undefined));

  if (!result.success) throw new FrameRequestError(response.status);

  return result.data;
};

export const stopListening = (key: string) => sendJson(framePath('chatStop', { key }), {});
