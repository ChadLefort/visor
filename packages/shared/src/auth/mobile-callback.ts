import * as z from 'zod/mini';

import { ManagedPortSchema, MAX_PORT, MIN_MANAGED_PORT } from '../network';
import { MOBILE_SSO_CALLBACK } from './oidc';

export const MOBILE_LOOPBACK_CALLBACK = {
  hosts: ['127.0.0.1', '[::1]'],
  path: MOBILE_SSO_CALLBACK.path,
  param: 'callback',
  minPort: MIN_MANAGED_PORT,
  maxPort: MAX_PORT,
  timeoutMs: 300_000,
} as const;

const LOOPBACK_HOSTS: readonly string[] = MOBILE_LOOPBACK_CALLBACK.hosts;

const isMobileLoopbackCallback = (value: string): boolean => {
  try {
    const url = new URL(value);

    if (url.protocol !== 'http:' || !LOOPBACK_HOSTS.includes(url.hostname)) return false;

    if (!url.port || !ManagedPortSchema.safeParse(Number(url.port)).success) return false;

    if (url.pathname !== MOBILE_LOOPBACK_CALLBACK.path) return false;

    if (url.username || url.password || url.search || url.hash) return false;

    return value === `${url.origin}${url.pathname}`;
  } catch {
    return false;
  }
};

export const MobileLoopbackCallbackSchema = z
  .string()
  .check(z.maxLength(128), z.refine(isMobileLoopbackCallback, 'Invalid sign-in callback.'));
