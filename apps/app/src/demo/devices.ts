import { join } from 'node:path';

import type { Device, DeviceList } from '@visor/shared/devices';

import { unavailable } from '~/server/devices/catalog';
import type { Devices } from '~/server/devices/service';

/** The chamber board after TEST-436's change, as Safari shows it on the demo's iPhone. */
const SCREEN = join(import.meta.dir, 'assets/phone-chambers.jpg');
/** The same screen as one H.264 keyframe in Annex B, so the panel plays it as live video. */
const VIDEO = join(import.meta.dir, 'assets/phone-chambers.h264');

const IPHONE: Device = {
  id: 'D3M0-1PH0-NE17',
  name: 'iPhone 17',
  platform: 'ios',
  version: 'iOS 27.0',
  booted: false,
};

// serve-sim's AVCC framing: a record's length, then its tag (1 description, 2 keyframe, 4 JPEG
// seed) and payload.
const avccRecord = (tag: number, payload: Uint8Array) => {
  const record = new Uint8Array(5 + payload.length);

  new DataView(record.buffer).setUint32(0, payload.length + 1);
  record[4] = tag;
  record.set(payload, 5);

  return record;
};

const concat = (parts: Uint8Array[]) => {
  const joined = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;

  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }

  return joined;
};

// The NAL units of an Annex B stream, split on its start codes.
const nalUnits = (stream: Uint8Array) => {
  const starts: number[] = [];

  for (let index = 0; index + 3 <= stream.length; index += 1)
    if (stream[index] === 0 && stream[index + 1] === 0 && stream[index + 2] === 1) {
      starts.push(index + 3);
      index += 2;
    }

  return starts.map((start, index) => {
    const end = (starts[index + 1] ?? stream.length + 3) - 3;
    // A four-byte start code leaves its leading zero on the unit before.
    const trimmed = stream[end - 1] === 0 && index + 1 < starts.length ? end - 1 : end;

    return stream.subarray(start, trimmed);
  });
};

const lengthPrefixed = (unit: Uint8Array) => {
  const prefix = new Uint8Array(4);

  new DataView(prefix.buffer).setUint32(0, unit.length);

  return concat([prefix, unit]);
};

/** The keyframe as serve-sim sends it: an avcC description, then the length-prefixed picture. */
const screenRecords = async () => {
  const units = nalUnits(await Bun.file(VIDEO).bytes());
  const sps = units.find((unit) => ((unit[0] ?? 0) & 0x1f) === 7);
  const pps = units.find((unit) => ((unit[0] ?? 0) & 0x1f) === 8);
  const slices = units.filter((unit) => ((unit[0] ?? 0) & 0x1f) === 5);

  if (!sps || !pps || !slices.length) throw new Error('The demo screen video has no keyframe.');

  const size = (unit: Uint8Array) => [unit.length >> 8, unit.length & 0xff];

  const description = concat([
    Uint8Array.from([1, sps[1] ?? 0, sps[2] ?? 0, sps[3] ?? 0, 0xff, 0xe1, ...size(sps)]),
    sps,
    Uint8Array.from([1, ...size(pps)]),
    pps,
  ]);

  return concat([
    avccRecord(4, await Bun.file(SCREEN).bytes()),
    avccRecord(1, description),
    avccRecord(2, concat(slices.map(lengthPrefixed))),
  ]);
};

// One still frame, then the stream stays open as a quiet simulator's does.
const stillStream = (chunk: Uint8Array) =>
  new ReadableStream<Uint8Array>({ start: (controller) => controller.enqueue(chunk) });

/**
 * One iPhone simulator that boots at once and shows a still screen of the demo's chamber board, so
 * the device panel works without Xcode or a device hub. Input is accepted and goes nowhere.
 */
export const createDemoDevices = (): Devices => {
  let booted = false;

  const find = (id: string) => {
    if (id !== IPHONE.id) throw unavailable('That device is gone. Pick another.');

    return { ...IPHONE, booted };
  };

  return {
    list: async (): Promise<DeviceList> => ({
      devices: [{ ...IPHONE, booted }],
      tools: {
        xcode: { path: '/Applications/Xcode.app/Contents/Developer' },
        android: { problem: 'No Android SDK: install Android Studio.' },
        hub: { version: 'demo', running: booted },
      },
    }),
    boot: async (id) => {
      find(id);
      booted = true;

      return { id };
    },
    shutdown: async (id) => {
      find(id);
      booted = false;
    },
    video: async (id, format) => {
      if (!find(id).booted) throw unavailable('The simulator is off. Boot it to see its screen.');

      if (format === 'h264')
        return { type: 'application/octet-stream', body: stillStream(await screenRecords()) };

      // The closing boundary after the frame tells the image it has the whole picture.
      const encoder = new TextEncoder();

      const frame = concat([
        encoder.encode('--frame\r\nContent-Type: image/jpeg\r\n\r\n'),
        await Bun.file(SCREEN).bytes(),
        encoder.encode('\r\n--frame\r\n'),
      ]);

      return { type: 'multipart/x-mixed-replace; boundary=frame', body: stillStream(frame) };
    },
    input: async (id) => {
      find(id);
    },
    screenshot: async (id) => {
      find(id);

      return Bun.file(SCREEN).bytes();
    },
    close: () => {
      booted = false;
    },
  };
};
