import { useEffect, useState } from 'react';

export const useExpired = (expiresAt: number) => {
  const [expired, setExpired] = useState(() => expiresAt <= Date.now());

  useEffect(() => {
    const timeout = window.setTimeout(() => setExpired(true), Math.max(0, expiresAt - Date.now()));

    return () => window.clearTimeout(timeout);
  }, [expiresAt]);

  return expired;
};
