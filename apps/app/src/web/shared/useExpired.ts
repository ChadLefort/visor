import { useEffect, useState } from 'react';

/** Whether a moment has passed, turning true when it does, and false again for a later one. */
export const useExpired = (expiresAt: number) => {
  const [passed, setPassed] = useState(() => (expiresAt <= Date.now() ? expiresAt : undefined));

  useEffect(() => {
    const timeout = window.setTimeout(
      () => setPassed(expiresAt),
      Math.max(0, expiresAt - Date.now()),
    );

    return () => window.clearTimeout(timeout);
  }, [expiresAt]);

  return passed === expiresAt;
};
