import type { GitAuthorPerson } from '@visor/shared/git';
import { type FC, useState } from 'react';

import { Initials } from '@/web/shared/PhotoAvatar';
import './assets/git-avatars.css';

type AuthorAvatarProps = {
  author: Pick<GitAuthorPerson, 'name' | 'avatar' | 'tone'>;
  size?: number;
};

/**
 * An author's picture, round, over their monogram: the monogram shows while the picture loads, and
 * stays when there's none or it fails to, so a row never changes its height.
 */
export const AuthorAvatar: FC<AuthorAvatarProps> = ({
  author: { name, avatar, tone },
  size = 16,
}) => {
  // What loading this picture came to, kept with its address so a new picture starts over.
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
