import { useSyncExternalStore } from 'react';

import { PHONE_QUERY } from './breakpoints';

const subscribe = (listener: () => void) => {
  const query = window.matchMedia(PHONE_QUERY);

  query.addEventListener('change', listener);

  return () => query.removeEventListener('change', listener);
};

const getMobileSnapshot = () => window.matchMedia(PHONE_QUERY).matches;
const getServerSnapshot = () => false;

export const useIsMobile = () =>
  useSyncExternalStore(subscribe, getMobileSnapshot, getServerSnapshot);
