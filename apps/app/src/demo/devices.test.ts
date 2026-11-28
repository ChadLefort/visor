import { expect, it } from 'bun:test';

import { avccChunk, createFramer } from '~/web/devices/stream';

import { createDemoDevices } from './devices';

// The first chunk of a still stream holds every record the screen needs.
const firstChunk = async (body: ReadableStream<Uint8Array>) => {
  const reader = body.getReader();
  const { value } = await reader.read();

  await reader.cancel();

  return value ?? new Uint8Array();
};

it('lists one iPhone that boots and shows its screen as serve-sim would', async () => {
  const devices = createDemoDevices();
  const [phone] = (await devices.list()).devices;

  expect(phone).toMatchObject({ name: 'iPhone 17', platform: 'ios', booted: false });

  const id = phone?.id ?? '';

  await expect(devices.video(id, 'h264', AbortSignal.timeout(1000))).rejects.toThrow('is off');

  await devices.boot(id);

  expect((await devices.list()).devices[0]?.booted).toBe(true);

  const video = await devices.video(id, 'h264', AbortSignal.timeout(1000));
  const records = createFramer()(await firstChunk(video.body)).map(avccChunk);

  expect(records.map((record) => record?.type)).toEqual(['seed', 'description', 'keyframe']);
  // An avcC record names High profile, which Chrome's decoder takes for this size.
  expect(records[1]?.payload[1]).toBe(0x64);

  const mjpeg = await devices.video(id, 'mjpeg', AbortSignal.timeout(1000));

  expect(mjpeg.type).toBe('multipart/x-mixed-replace; boundary=frame');
  await expect(devices.boot('somebody-else')).rejects.toThrow('That device is gone');
});
