import { User } from 'lucide-react';
import type { FC } from 'react';

import { ownerInitials, useOwnerName, useOwnerPhoto } from './api';

export const Avatar: FC = () => {
  const photo = useOwnerPhoto().data;
  const initials = ownerInitials(useOwnerName());

  if (photo)
    return (
      <span className="message-avatar user-avatar overflow-hidden" aria-hidden="true">
        <img className="h-full w-full object-cover" src={photo} alt="" width={34} height={34} />
      </span>
    );

  return (
    <span className="message-avatar user-avatar user-initials" aria-hidden="true">
      {initials || <User size={18} />}
    </span>
  );
};
