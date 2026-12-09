import { initialsOf } from '@visor/shared/avatars/initials';
import { User } from 'lucide-react';
import type { FC } from 'react';

import { useOwnerName, useOwnerPhoto } from './api';

export const Avatar: FC = () => {
  const photo = useOwnerPhoto();
  const initials = initialsOf(useOwnerName());

  if (photo) {
    return (
      <span className="message-avatar user-avatar user-photo" aria-hidden="true">
        <img src={photo} alt="" width={34} height={34} />
      </span>
    );
  }

  return (
    <span className="message-avatar user-avatar user-initials" aria-hidden="true">
      {initials || <User size={18} />}
    </span>
  );
};
