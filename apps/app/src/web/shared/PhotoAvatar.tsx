import { initialsOf } from '@visor/shared/avatars/initials';
import { useState } from 'react';
import type { FC } from 'react';

export const Initials: FC<{ name: string; size?: number }> = ({ name, size }) => (
  <span
    className="avatar-initials"
    aria-hidden="true"
    style={size ? { width: size, height: size } : undefined}
  >
    {initialsOf(name) || '?'}
  </span>
);

export const PhotoAvatar: FC<{ name: string; src?: string; size?: number }> = ({
  name,
  src,
  size,
}) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) return <Initials name={name} size={size} />;

  return (
    <img
      className="avatar-image"
      src={src}
      alt=""
      width={size ?? 24}
      height={size ?? 24}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
};
