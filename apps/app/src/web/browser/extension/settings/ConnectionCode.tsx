import { displayTime } from '@visor/ui/display-time';
import { type FC, useEffect, useState } from 'react';

import { CopyCode } from '@/web/shared/CopyCode';

type ConnectionCodeProps = { code: string; expiresAt: number };

export const ConnectionCode: FC<ConnectionCodeProps> = ({ code, expiresAt }) => {
  const [expired, setExpired] = useState(() => expiresAt <= Date.now());

  useEffect(() => {
    const timeout = window.setTimeout(() => setExpired(true), Math.max(0, expiresAt - Date.now()));

    return () => window.clearTimeout(timeout);
  }, [expiresAt]);

  if (expired)
    return (
      <p className="settings-section-description" role="status">
        This connection code has expired. Generate a new one to connect.
      </p>
    );

  return (
    <CopyCode
      label="Connection code"
      code={code}
      description={`Paste it into the Chrome extension. Expires ${displayTime(new Date(expiresAt).toISOString())}.`}
    />
  );
};
