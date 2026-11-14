import { useSyncExternalStore } from 'react';

const MOBILE_QUERY = '(max-width: 760px)';

const subscribe = (listener: () => void) => {
  const query = window.matchMedia(MOBILE_QUERY);

  query.addEventListener('change', listener);

  return () => query.removeEventListener('change', listener);
};

const getMobileSnapshot = () => window.matchMedia(MOBILE_QUERY).matches;
const getServerSnapshot = () => false;

export const useIsMobile = () =>
  useSyncExternalStore(subscribe, getMobileSnapshot, getServerSnapshot);
