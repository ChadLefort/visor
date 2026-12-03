import type { GitAuthorPerson } from '@visor/shared/git/git';
import { useState } from 'react';
import type { FC } from 'react';

import { Initials } from '~/web/shared/PhotoAvatar';
import './assets/git-avatars.css';

type AuthorAvatarProps = {
  author: Pick<GitAuthorPerson, 'name' | 'avatar' | 'tone'>;
  size?: number;
};

export const AuthorAvatar: FC<AuthorAvatarProps> = ({
  author: { name, avatar, tone },
  size = 16,
}) => {
  const [settled, setSettled] = useState<{ avatar: string; loaded: boolean }>();
  const loaded = settled?.avatar === avatar ? settled.loaded : undefined;

  return (
    <span
      className="git-avatar"
      style={{ width: size, height: size, fontSize: size, color: `var(--${tone})` }}
    >
      <Initials name={name} size={size} />
      {avatar && loaded !== false && (
        <img
          className="git-avatar-image"
          src={avatar}
          alt=""
          width={size}
          height={size}
          data-loaded={loaded || undefined}
          onLoad={() => setSettled({ avatar, loaded: true })}
          onError={() => setSettled({ avatar, loaded: false })}
        />
      )}
    </span>
  );
};
