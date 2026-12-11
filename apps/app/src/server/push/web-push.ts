import type * as WebPush from 'web-push';

export type PushSubscription = { endpoint: string; p256dh: string; auth: string };

export type VapidKeys = { publicKey: string; privateKey: string };

export type PushResult = 'sent' | 'gone' | 'failed';

let webPushModule: Promise<typeof WebPush> | undefined;

const loadWebPush = () => (webPushModule ??= import('web-push'));

export const fromBase64Url = (text: string): Uint8Array<ArrayBuffer> =>
  new Uint8Array(Buffer.from(text, 'base64url'));

export const createVapidKeys = async (): Promise<VapidKeys> =>
  (await loadWebPush()).generateVAPIDKeys();

// VAPID's contact has to be an https: or mailto: address, and only localhost subscribes over http.
const contact = (subject: string) =>
  subject.startsWith('https:') ? subject : 'mailto:pi@localhost';

export const sendPush = async (input: {
  subscription: PushSubscription;
  payload: unknown;
  keys: VapidKeys;
  subject: string;
  fetch?: typeof fetch;
}): Promise<PushResult> => {
  const send = input.fetch ?? fetch;
  const { endpoint, p256dh, auth } = input.subscription;

  try {
    const { generateRequestDetails } = await loadWebPush();

    const request = generateRequestDetails(
      { endpoint, keys: { p256dh, auth } },
      JSON.stringify(input.payload),
      {
        vapidDetails: { subject: contact(input.subject), ...input.keys },
        TTL: 24 * 60 * 60,
        urgency: 'high',
      },
    );

    // Some header values are numbers, and fetch works out the length itself.
    const headers = Object.fromEntries(
      Object.entries(request.headers).flatMap(([name, value]) =>
        name === 'Content-Length' ? [] : [[name, String(value)]],
      ),
    );

    const response = await send(request.endpoint, {
      method: request.method,
      headers,
      body: new Uint8Array(request.body),
      signal: AbortSignal.timeout(10_000),
    });

    await response.body?.cancel().catch(() => {
      // The response status determines delivery; its unused body may already be closed.
    });

    if (response.status === 404 || response.status === 410) return 'gone';

    return response.ok ? 'sent' : 'failed';
  } catch {
    // The caller records failed delivery without persisting provider error details.

    return 'failed';
  }
};
