import { type FC, useState } from 'react';

/** Someone's initials in a photo's place, at the photo's `size` when it's other than 24 px. */
export const Initials: FC<{ name: string; size?: number }> = ({ name, size }) => (
  <span
    className="avatar-initials"
    aria-hidden="true"
    style={size ? { width: size, height: size } : undefined}
  >
    {name
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || '?'}
  </span>
);

/** Someone's photo from one of the app's avatar routes, or their initials without one. */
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
