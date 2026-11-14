import type { JiraPerson } from '@visor/shared/jira-panel';
import { UserRound } from 'lucide-react';
import { type FC, useState } from 'react';

import { Initials } from '@/web/github/parts';

export const PersonAvatar: FC<{ person?: JiraPerson; size?: number }> = ({ person, size = 24 }) => {
  const [failed, setFailed] = useState(false);

  if (!person) return <UserRound size={size - 6} className="avatar-empty" aria-hidden="true" />;

  if (!person.avatar || failed) return <Initials name={person.name} />;

  return (
    <img
      className="avatar-image"
      src={`/api/jira/avatar?u=${encodeURIComponent(person.avatar)}`}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
};
