import { PUSH_ROUTES, PushSettingsViewSchema } from '@visor/shared/notifications/push';
import { call, post } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { PushApp } from '~/server/push/route';
import { inInstanceFrame } from '~/web/instances/frame';
import { preferences } from '~/web/preferences/store';
import { inDesktopApp } from '~/web/shared/desktop-bridge';

const api = hc<PushApp>('/api');

/**
 * Phones and browsers get notices from the server, even closed; the desktop app has its own, and
 * an instance shown inside another's app sends them through that one.
 */
export const pushSupport = () =>
  typeof window !== 'undefined' &&
  !inDesktopApp() &&
  !inInstanceFrame() &&
  window.isSecureContext &&
  'PushManager' in window &&
  Boolean(navigator.serviceWorker);

const bytes = (base64url: string) =>
  Uint8Array.from(atob(base64url.replaceAll('-', '+').replaceAll('_', '/')), (character) =>
    character.charCodeAt(0),
  );

const base64url = (buffer: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

const sameKey = (subscription: PushSubscription, publicKey: string) => {
  const current = subscription.options.applicationServerKey;

  return current !== null && base64url(current) === publicKey.replace(/=+$/, '');
};

export const subscribePush = async () => {
  const registration = await navigator.serviceWorker.ready;
  // oxlint-disable-next-line react-doctor/server-sequential-independent-await -- Waits for the service worker first so no key request goes out without one.
  const { publicKey } = await call(api.push.$get());
  const key = bytes(publicKey);
  let subscription = await registration.pushManager.getSubscription();

  // A subscription made with an older server key can't be sent to any more.
  if (subscription && !sameKey(subscription, publicKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }

  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });

  // The browser types its subscription looser than the server checks it, so it goes as it is.
  return post(`/api${PUSH_ROUTES.subscribe}`, PushSettingsViewSchema, {
    subscription: subscription.toJSON(),
    origin: location.origin,
  });
};

/** Signs this browser up again where the owner has notifications on, after the server let it go. */
export const keepSubscribed = async () => {
  if (
    !preferences.getState().notifications ||
    !pushSupport() ||
    Notification.permission !== 'granted'
  ) {
    return;
  }

  await subscribePush().catch(() => {});
};

export const unsubscribePush = async () => {
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();

  if (!subscription) return undefined;

  // The browser's side first: once it's gone, the server drops the device at its next send even
  // when this request doesn't reach it.
  await subscription.unsubscribe();

  return call(api.push.unsubscribe.$post({ json: { endpoint: subscription.endpoint } })).catch(
    () => undefined,
  );
};
