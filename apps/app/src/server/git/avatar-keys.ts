import { createHmac } from 'node:crypto';

import { GIT_LANE_COLORS } from '@visor/shared/git';

const AVATAR_HOST = 'https://avatars.githubusercontent.com';
const SIZE = 64;

const ID = '[1-9]\\d{0,11}';
const LOGIN = '[a-z0-9](?:[a-z0-9-]{0,38})';

export const AVATAR_KEY = new RegExp(`^(?:u${ID}|l-${LOGIN})$`);

const NOREPLY_WITH_ID = new RegExp(
  `^(${ID})\\+[a-z0-9-]+(?:\\[bot\\])?@users\\.noreply\\.github\\.com$`,
  'i',
);

const NOREPLY_WITH_LOGIN = new RegExp(`^(${LOGIN})@users\\.noreply\\.github\\.com$`, 'i');

/** noreply forms: `<id>+<login>@` carries the id, an older `<login>@` only the login. */
export const noreplyKey = (email: string) => {
  const id = NOREPLY_WITH_ID.exec(email)?.[1];

  if (id) return `u${id}`;

  const login = NOREPLY_WITH_LOGIN.exec(email)?.[1];

  return login ? `l-${login.toLowerCase()}` : undefined;
};

export const sourceOf = (key: string) =>
  `${AVATAR_HOST}/${key.startsWith('u') ? `u/${key.slice(1)}` : key.slice(2)}?s=${SIZE}`;

export const keyOfAccount = (login: string, picture: string) => {
  const id = new RegExp(`^${AVATAR_HOST}/u/(${ID})(?:[?#]|$)`).exec(picture)?.[1];

  if (id) return `u${id}`;

  const named = `l-${login.toLowerCase()}`;

  return AVATAR_KEY.test(named) ? named : null;
};

/** HMAC under the profile's secret, so stored rows can't be checked against guessed emails. */
export const hashOf = (secret: string, email: string) =>
  createHmac('sha256', secret).update(email.trim().toLowerCase()).digest('hex');

export const toneOf = (hash: string) =>
  GIT_LANE_COLORS[Number.parseInt(hash.slice(0, 8), 16) % GIT_LANE_COLORS.length] ?? 'blue';
