import { stripVTControlCharacters } from 'node:util';

export type Ring = (alert: { title: string; body: string }) => void;

type Terminal = {
  write: (text: string) => void;
  notify: (message: string, title: string) => void;
};

const BELL = '\u0007';

const plain = (text: string) =>
  stripVTControlCharacters(text)
    .replaceAll(/\p{Cc}+/gu, ' ')
    .trim();

export const terminalRing =
  ({ write, notify }: Terminal): Ring =>
  ({ title, body }) => {
    write(BELL);
    notify(plain(body) || plain(title), plain(title));
  };
