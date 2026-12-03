import type { JiraPerson } from '@visor/shared/jira/jira-panel';
import { UserRound } from 'lucide-react';
import type { FC } from 'react';

import { PhotoAvatar } from '~/web/shared/PhotoAvatar';

export const PersonAvatar: FC<{ person?: JiraPerson; size?: number }> = ({ person, size = 24 }) => {
  if (!person) return <UserRound size={size - 6} className="avatar-empty" aria-hidden="true" />;

  // At the photo's size, so a photo that fails to load doesn't change its row's height.
  return (
    <PhotoAvatar
      name={person.name}
      src={person.avatar && `/api/jira/avatar?u=${encodeURIComponent(person.avatar)}`}
      size={size}
    />
  );
};
