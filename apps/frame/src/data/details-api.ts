import { FrameVacuumMapSchema } from '@visor/frame-shared/devices/vacuum';
import type { FrameVacuumMap } from '@visor/frame-shared/devices/vacuum';
import { FrameMediaQueueSchema, FrameSensorHistorySchema } from '@visor/frame-shared/wire/devices';
import type {
  FrameMediaQueue,
  FrameSensorDays,
  FrameSensorHistory,
} from '@visor/frame-shared/wire/devices';
import { FrameChatSchema, FrameListeningSchema, framePath } from '@visor/frame-shared/wire/frame';
import type { FrameChat } from '@visor/frame-shared/wire/frame';

import { jsonBody, requestJson, sendJson } from './api';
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

export const listenForChat = (key: string) =>
  requestJson(framePath('chatListen', { key }), FrameListeningSchema, jsonBody({}));

export const stopListening = (key: string) => sendJson(framePath('chatStop', { key }), {});
