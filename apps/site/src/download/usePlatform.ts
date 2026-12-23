import { useSyncExternalStore } from 'react';

import { detectPlatform } from './platform';
import type { Platform } from './platform';

const noSubscription = () => () => {};

const browserPlatform = () =>
  detectPlatform(
    navigator.userAgent,
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform,
  );

const unknownPlatform = (): Platform => 'other';

export const usePlatform = () =>
  useSyncExternalStore(noSubscription, browserPlatform, unknownPlatform);
