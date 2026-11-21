import { displayTime } from '@visor/ui/display-time';
import type { FC } from 'react';

import { CopyCode } from '@/web/shared/CopyCode';
import { useExpired } from '@/web/shared/useExpired';

type ConnectionCodeProps = { code: string; expiresAt: number };

export const ConnectionCode: FC<ConnectionCodeProps> = ({ code, expiresAt }) => {
  const expired = useExpired(expiresAt);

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
