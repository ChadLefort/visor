import type { DevicePlatform } from '@visor/shared/devices';
import { ErrorSchema } from '@visor/shared/responses';

/** Asking the hub for the stream, then waiting for its first frame, then showing it. */
export type StreamStatus = 'connecting' | 'waiting' | 'streaming' | 'error';

type StreamEvents = {
  onStatus: (status: StreamStatus, detail?: string) => void;
  /** The screen's size in pixels, when it first shows and whenever it turns. */
  onSize: (width: number, height: number) => void;
  /** WebCodecs can't play this stream, so the screen shows serve-sim's MJPEG at this address. */
  onMjpeg: (url: string) => void;
};

const RETRY = 1000;
const FIRST_FRAME = 15_000;
/** Frames waiting to decode past this mean the decoder fell behind; a new stream starts fresh. */
const BACKLOG = 8;
const FRAME_US = 16_667;
const SEMU_MAGIC = 0x53454d55;
const SEMU_HEADER = 16;

const videoUrl = (id: string, format: 'h264' | 'mjpeg') =>
  `/api/devices/${encodeURIComponent(id)}/video?format=${format}`;

const webCodecs = () => 'VideoDecoder' in globalThis && 'EncodedVideoChunk' in globalThis;

type AvccChunk = {
  type: 'description' | 'keyframe' | 'delta' | 'seed';
  payload: Uint8Array;
};

const AVCC_TAGS = ['description', 'keyframe', 'delta', 'seed'] as const;

/**
 * Splits a byte stream into the records behind each 32-bit length: serve-sim's AVCC records, whose
 * first byte is a tag, or Visor's framing of an emulator's packets.
 */
export const createFramer = () => {
  let buffer = new Uint8Array(0);

  return (bytes: Uint8Array) => {
    const joined = new Uint8Array(buffer.length + bytes.length);

    joined.set(buffer);
    joined.set(bytes, buffer.length);

    const records: Uint8Array[] = [];
    let offset = 0;

    while (joined.length - offset >= 4) {
      const length = new DataView(joined.buffer, offset, 4).getUint32(0);

      if (joined.length - offset - 4 < length) break;

      records.push(joined.slice(offset + 4, offset + 4 + length));
      offset += 4 + length;
    }

    buffer = joined.slice(offset);

    return records;
  };
};

export const avccChunk = (record: Uint8Array): AvccChunk | undefined => {
  const type = AVCC_TAGS[(record[0] ?? 0) - 1];

  return type ? { type, payload: record.subarray(1) } : undefined;
};

const hex = (byte = 0) => byte.toString(16).padStart(2, '0');

/** The decoder's codec string from an avcC record or an SPS's profile, constraint and level bytes. */
export const avcCodec = (bytes: Uint8Array) =>
  `avc1.${hex(bytes[1])}${hex(bytes[2])}${hex(bytes[3])}`;

/** An emulator packet's H.264, past serve-emu's header when it has one. */
export const semuPacket = (packet: Uint8Array) => {
  if (packet.length > SEMU_HEADER) {
    const view = new DataView(packet.buffer, packet.byteOffset, SEMU_HEADER);

    if (view.getUint32(0) === SEMU_MAGIC && view.getUint8(4) === 1)
      return { data: packet.subarray(SEMU_HEADER), key: (view.getUint8(5) & 1) === 1 };
  }

  return { data: packet, key: undefined };
};

/** Whether an Annex B access unit holds an IDR, and its SPS if it carries one. */
export const scanAccessUnit = (bytes: Uint8Array) => {
  let key = false;
  let sps: Uint8Array | undefined;

  for (let index = 0; index + 3 < bytes.length; index += 1) {
    if (bytes[index] !== 0 || bytes[index + 1] !== 0) continue;

    const start =
      bytes[index + 2] === 1 ? 3 : bytes[index + 2] === 0 && bytes[index + 3] === 1 ? 4 : 0;

    if (!start) continue;

    const type = (bytes[index + start] ?? 0) & 0x1f;

    if (type === 7) sps ??= bytes.subarray(index + start);

    if (type === 5) key = true;

    index += start;
  }

  return { key, sps };
};

/**
 * WebCodecs' H.264 decoder, which waits for a keyframe after each configure and hands each frame
 * to `onFrame`. `onStall` runs when it falls behind or fails, so the stream can start over.
 */
const createDecoder = (onFrame: (frame: VideoFrame) => void, onStall: () => void) => {
  let decoder: VideoDecoder | undefined;
  let waitingForKey = true;
  let timestamp = 0;

  const close = () => {
    if (decoder?.state !== 'closed') decoder?.close();

    decoder = undefined;
    waitingForKey = true;
  };

  return {
    configured: () => decoder?.state === 'configured',
    /** False when this browser can't decode the stream. */
    configure: async (config: VideoDecoderConfig) => {
      const full = { ...config, optimizeForLatency: true };

      const { supported } = await VideoDecoder.isConfigSupported(full).catch(() => ({
        supported: false,
      }));

      if (!supported) return false;

      close();
      decoder = new VideoDecoder({
        output: (frame) => {
          onFrame(frame);
          frame.close();
        },
        error: onStall,
      });
      decoder.configure(full);

      return true;
    },
    decode: (key: boolean, data: Uint8Array) => {
      if (decoder?.state !== 'configured' || (waitingForKey && !key)) return;

      waitingForKey = false;

      // An idle simulator may not send another keyframe for minutes; a new stream starts with one.
      if (decoder.decodeQueueSize > BACKLOG) return onStall();

      decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp, data }));
      timestamp += FRAME_US;
    },
    close,
  };
};

type Decoder = ReturnType<typeof createDecoder>;

// Decodes one record of the stream, or answers false when this browser can't decode it.
const playRecord = async (
  platform: DevicePlatform,
  decoder: Decoder,
  record: Uint8Array,
  seed: (jpeg: Uint8Array) => void,
) => {
  if (platform === 'android') {
    const packet = semuPacket(record);
    const scanned = packet.key === false ? undefined : scanAccessUnit(packet.data);

    if (
      scanned?.sps &&
      !decoder.configured() &&
      !(await decoder.configure({ codec: avcCodec(scanned.sps) }))
    )
      return false;

    decoder.decode(packet.key ?? scanned?.key ?? false, packet.data);

    return true;
  }

  const chunk = avccChunk(record);

  if (chunk?.type === 'seed') seed(chunk.payload);
  else if (chunk?.type === 'description')
    return decoder.configure({ codec: avcCodec(chunk.payload), description: chunk.payload });
  else if (chunk) decoder.decode(chunk.type === 'keyframe', chunk.payload);

  return true;
};

// What the server said went wrong, in place of the stream it didn't send.
const refusal = async (response: Response) => {
  const answer = ErrorSchema.safeParse(await response.json().catch(() => null));

  return answer.success ? answer.data.error : `The device stream answered ${response.status}.`;
};

/** Hands each record of a stream to `each` until it ends, or false once `each` answers false. */
const eachRecord = async (
  body: ReadableStream<Uint8Array>,
  each: (record: Uint8Array) => Promise<boolean>,
) => {
  const framer = createFramer();
  // Safari's WebView can't iterate a stream with `for await`.
  const reader = body.getReader();

  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read())
    for (const record of framer(chunk.value)) if (!(await each(record))) return false;

  return true;
};

// Draws a frame, sizing the canvas to it first when the screen's size changed, as when it turns.
const drawFrame = (
  canvas: HTMLCanvasElement,
  frame: CanvasImageSource,
  width: number,
  height: number,
  onSize: StreamEvents['onSize'],
) => {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
    onSize(width, height);
  }

  canvas.getContext('2d')?.drawImage(frame, 0, 0, width, height);
};

// serve-sim's JPEG of the screen, drawn ahead of the video's first frame; it isn't live on its own.
const drawSeed = (
  canvas: HTMLCanvasElement,
  jpeg: Uint8Array,
  shouldDraw: () => boolean,
  onSize: StreamEvents['onSize'],
) =>
  void createImageBitmap(new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }))
    .then((bitmap) => {
      if (shouldDraw()) drawFrame(canvas, bitmap, bitmap.width, bitmap.height, onSize);

      bitmap.close();
    })
    .catch(() => {});

type StreamAttempt = {
  id: string;
  platform: DevicePlatform;
  decoder: Decoder;
  signal: AbortSignal;
  onWaiting: () => void;
  onSeed: (jpeg: Uint8Array) => void;
};

type StreamOutcome =
  { kind: 'refused'; detail: string } | { kind: 'unsupported' | 'dropped' | 'empty' };

const readStream = async ({
  id,
  platform,
  decoder,
  signal,
  onWaiting,
  onSeed,
}: StreamAttempt): Promise<StreamOutcome> => {
  let working = false;

  try {
    // The first request attaches the simulator's stream, which can take a while; frames are due
    // once it answers.
    const response = await fetch(videoUrl(id, 'h264'), { signal });

    // Asking again would only be refused again, so it waits for the Try again button.
    if (!response.ok || !response.body) return { kind: 'refused', detail: await refusal(response) };

    onWaiting();

    const decodable = await eachRecord(response.body, async (record) => {
      const played = await playRecord(platform, decoder, record, onSeed);

      working ||= played;

      return played;
    });

    if (!decodable) return { kind: 'unsupported' };
  } catch {
    // A stream that played and then dropped or stalled is retried below.
  }

  return { kind: working ? 'dropped' : 'empty' };
};

// Draws decoded frames and JPEG seeds onto the canvas, timing out if the first live frame stalls.
const createCanvasSink = (
  canvas: HTMLCanvasElement,
  onSize: StreamEvents['onSize'],
  onLive: () => void,
  onStall: () => void,
) => {
  let shown = false;
  let firstFrame: ReturnType<typeof setTimeout> | undefined;

  const clearWait = () => {
    clearTimeout(firstFrame);
    firstFrame = undefined;
  };

  const decoder = createDecoder((frame) => {
    drawFrame(canvas, frame, frame.displayWidth, frame.displayHeight, onSize);

    if (!shown) {
      shown = true;
      clearWait();
      onLive();
    }
  }, onStall);

  return {
    decoder,
    reset: () => {
      shown = false;
    },
    expectFrame: () => {
      clearWait();
      firstFrame = setTimeout(onStall, FIRST_FRAME);
    },
    clearWait,
    seed: (jpeg: Uint8Array) => drawSeed(canvas, jpeg, () => !shown, onSize),
    close: () => {
      clearWait();
      decoder.close();
    },
  };
};

/**
 * Plays a device's screen into a canvas: H.264 through WebCodecs, or MJPEG in an image where the
 * WebView has no WebCodecs. It reconnects on its own until `stop`.
 */
export const startStream = (
  id: string,
  platform: DevicePlatform,
  canvas: HTMLCanvasElement,
  events: StreamEvents,
) => {
  let stopped = false;
  let controller: AbortController | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const status = (next: StreamStatus, detail?: string) => {
    if (!stopped) events.onStatus(next, detail);
  };

  // Only a decoded frame is live: the decoder shows none before a keyframe.
  const sink = createCanvasSink(
    canvas,
    events.onSize,
    () => status('streaming'),
    () => controller?.abort(),
  );

  const cantDecode = () => {
    sink.clearWait();

    if (platform === 'ios') events.onMjpeg(videoUrl(id, 'mjpeg'));
    else status('error', "This browser can't show Android screens.");
  };

  const read = async () => {
    controller = new AbortController();
    sink.reset();

    const outcome = await readStream({
      id,
      platform,
      decoder: sink.decoder,
      signal: controller.signal,
      onWaiting: () => {
        sink.expectFrame();
        status('waiting');
      },
      onSeed: sink.seed,
    });

    if (outcome.kind === 'refused') return status('error', outcome.detail);

    if (outcome.kind === 'unsupported') {
      controller.abort();

      return cantDecode();
    }

    sink.decoder.close();

    if (stopped) return;

    // So does one that never played.
    if (outcome.kind === 'empty') return status('error', 'The device hub sent no picture.');

    status('connecting');
    retry = setTimeout(() => void read(), RETRY);
  };

  status('connecting');

  if (webCodecs()) void read();
  else cantDecode();

  return () => {
    stopped = true;
    clearTimeout(retry);
    controller?.abort();
    sink.close();
  };
};
