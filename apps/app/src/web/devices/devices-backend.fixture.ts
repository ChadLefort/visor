import type { DeviceList } from '@visor/shared/devices';

export const UDID = 'BCAC5D25-7505-4FF5-8D43-2140A6930BB3';

// An 4x8 JPEG, which the stream sends as its seed frame the way serve-sim does before H.264.
const JPEG = Uint8Array.from(
  atob(
    '/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAABKADAAQAAAABAAAACAAAAAD/wAARCAAIAAQDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9sAQwAGBgYGBgYKBgYKDgoKCg4SDg4ODhIXEhISEhIXHBcXFxcXFxwcHBwcHBwcIiIiIiIiJycnJycsLCwsLCwsLCws/9sAQwEHBwcLCgsTCgoTLh8aHy4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4u/90ABAAB/9oADAMBAAIRAxEAPwDoPDN/Z3+kx3MEyWgY8ouxcnA5OQST2yewroN0P/QQ/wDHo/8A4ivJPCP/ACBIv89hXTVfsYh7Rn//2Q==',
  ),
  (character) => character.charCodeAt(0),
);

export const tools = (xcode?: string): DeviceList['tools'] => ({
  xcode: xcode ? { path: xcode } : { problem: 'No simulators: install Xcode from the App Store.' },
  android: { problem: 'No Android SDK: install Android Studio.' },
  hub: { version: '0.19.1', running: false },
});

export const phone = (booted: boolean) => ({
  id: UDID,
  name: 'Visor iPhone 17',
  platform: 'ios' as const,
  version: 'iOS 27.0',
  booted,
});

const bytes = (base64: string) =>
  Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));

// A 64x128 H.264 keyframe, the seed's shape but big enough for Chrome's decoder, as serve-sim sends
// it: its avcC description, then its length-prefixed IDR.
const DESCRIPTION = bytes('AULACv/hABdnQsAK2QQRsBEAAAMAAQAAAwAyDxImSAEABWjLg8sg');
const KEYFRAME = bytes('AAAAK2WIhArxGKAAJAMcAAQ644AAl8ScnJ11111111111111111111111111114=');

// serve-sim's AVCC framing: a record's length, then its tag and payload.
const avccRecord = (tag: number, payload: Uint8Array) => {
  const record = new Uint8Array(5 + payload.length);

  new DataView(record.buffer).setUint32(0, payload.length + 1);
  record[4] = tag;
  record.set(payload, 5);

  return record;
};

// The JPEG seed, then the video, unless only the seed comes as from an encoder that sent no keyframe.
// Like serve-sim's, the stream stays open, since the decoder's frames come after the records.
const screenStream = (seedOnly = false) =>
  new Response(
    new ReadableStream({
      start: (controller) => {
        controller.enqueue(avccRecord(4, JPEG));

        if (seedOnly) return;

        controller.enqueue(avccRecord(1, DESCRIPTION));
        controller.enqueue(avccRecord(2, KEYFRAME));
      },
    }),
    { headers: { 'Content-Type': 'application/octet-stream' } },
  );

const mjpegStream = () =>
  new Response(
    new Blob([
      '--frame\r\nContent-Type: image/jpeg\r\n\r\n',
      JPEG,
      '\r\n--frame\r\nContent-Type: image/jpeg\r\n\r\n',
      JPEG,
      '\r\n',
    ]),
    { headers: { 'Content-Type': 'multipart/x-mixed-replace; boundary=frame' } },
  );

type Backend = {
  list: DeviceList;
  /** The stream sends its JPEG seed and no video. */
  seedOnly?: boolean;
  videoError?: string;
  inputFailures?: number;
  /** The video answers once this settles. */
  videoHeld?: Promise<void>;
};

/**
 * The devices backend: it lists `list`, boots, streams the screen as serve-sim does unless told to
 * fail, and takes input, failing the first `inputFailures`. It records what was posted and each
 * video request.
 */
export const devicesBackend = ({
  list,
  seedOnly,
  videoError,
  inputFailures = 0,
  videoHeld,
}: Backend) => {
  const posted: { path: string; body: unknown }[] = [];
  let failing = inputFailures;
  const videos: string[] = [];
  let current = list;

  const handleRequest = async (request: Request) => {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/api/devices') return Response.json(current);

    if (request.method === 'GET' && url.pathname.endsWith('/video')) {
      videos.push(url.pathname);
      await videoHeld;

      if (videoError) return Response.json({ error: videoError }, { status: 503 });

      return url.searchParams.get('format') === 'mjpeg' ? mjpegStream() : screenStream(seedOnly);
    }

    if (request.method === 'POST' && url.pathname.startsWith('/api/devices/')) {
      const text = await request.text();

      posted.push({ path: url.pathname, body: text ? JSON.parse(text) : undefined });

      if (url.pathname.endsWith('/input') && failing > 0) {
        failing -= 1;

        return Response.json({ error: 'The device hub could not do that.' }, { status: 503 });
      }

      if (url.pathname.endsWith('/boot'))
        current = {
          ...current,
          devices: current.devices.map((device) => ({ ...device, booted: true })),
        };

      return Response.json(url.pathname.endsWith('/input') ? { ok: true } : { id: UDID });
    }

    return undefined;
  };

  return { handleRequest, posted, videos };
};
