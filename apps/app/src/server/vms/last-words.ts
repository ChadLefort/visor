import { stripVTControlCharacters } from 'node:util';

import { maskSecrets } from '@visor/shared/secret-text';

const LINES = 3;
const LENGTH = 400;

const ENVIRONMENT_VALUE = /\b([A-Z][A-Z0-9]*_[A-Z0-9_]*=)(?:"[^"]*"|'[^']*'|\S+)/g;

const URL_LOGIN = /(\/\/)[^\s/@]+@/g;

export const lastWords = (printed: string) => {
  const said = maskSecrets(stripVTControlCharacters(printed))
    .replaceAll(ENVIRONMENT_VALUE, '$1[REDACTED]')
    .replaceAll(URL_LOGIN, '$1')
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-LINES)
    .join(' ');

  const kept = said.length > LENGTH ? `…${said.slice(-LENGTH)}` : said;

  return !kept || /[.!?]$/.test(kept) ? kept : `${kept}.`;
};
