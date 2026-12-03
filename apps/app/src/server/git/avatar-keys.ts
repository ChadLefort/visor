import { createHmac } from 'node:crypto';

import { GIT_LANE_COLORS } from '@visor/shared/git/git';

export const AVATAR_HOST = 'https://avatars.githubusercontent.com';
const SIZE = 64;

const ID = String.raw`[1-9]\d{0,11}`;
const LOGIN = '[a-z0-9](?:[a-z0-9-]{0,38})';

export const AVATAR_KEY = new RegExp(`^(?:u${ID}|l-${LOGIN})$`);
const AVATAR_ID_PATH = new RegExp(`^/u/(${ID})$`);

const NOREPLY_WITH_ID = new RegExp(
  `^(${ID})\\+[a-z0-9-]+(?:\\[bot\\])?@users\\.noreply\\.github\\.com$`,
  'i',
);

const NOREPLY_WITH_LOGIN = new RegExp(`^(${LOGIN})@users\\.noreply\\.github\\.com$`, 'i');

export const noreplyKey = (email: string) => {
  const id = NOREPLY_WITH_ID.exec(email)?.[1];

  if (id) return `u${id}`;

  const login = NOREPLY_WITH_LOGIN.exec(email)?.[1];

  return login ? `l-${login.toLowerCase()}` : undefined;
};

export const sourceOf = (key: string) =>
  `${AVATAR_HOST}/${key.startsWith('u') ? `u/${key.slice(1)}` : key.slice(2)}?s=${SIZE}`;

export const keyOfAccount = (login: string, picture: string) => {
  const url = URL.parse(picture);
  const id = url?.origin === AVATAR_HOST ? AVATAR_ID_PATH.exec(url.pathname)?.[1] : undefined;

  if (id) return `u${id}`;

  const named = `l-${login.toLowerCase()}`;

  return AVATAR_KEY.test(named) ? named : null;
};

// HMAC with the profile's secret so stored rows can't be tested against guessed emails.
export const hashOf = (secret: string, email: string) =>
  createHmac('sha256', secret).update(email.trim().toLowerCase()).digest('hex');

export const toneOf = (hash: string) =>
  GIT_LANE_COLORS[Number.parseInt(hash.slice(0, 8), 16) % GIT_LANE_COLORS.length] ?? 'blue';
