import { useEffect, useState } from 'react';

export const useNow = (ticking: boolean, interval = 1000) => {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!ticking) return;

    const timer = setInterval(() => setNow(Date.now()), interval);

    return () => clearInterval(timer);
  }, [ticking, interval]);

  return now;
};
