import { readFileSync } from 'node:fs';

const THEME = '<link rel="stylesheet" href="/styles/theme.css" />';
const SCENES = '<script type="module" src="/scripts/scenes.js"></script>';

const read = (file: URL) => readFileSync(file, 'utf8');

export const LOOK_FILES = {
  'styles/theme.css': read(new URL('./theme.css', import.meta.url)),
  'scripts/scenes.js': read(new URL('./scenes.js', import.meta.url)),
};

export const LOOK_HEAD = `${THEME}\n    ${SCENES}`;

export const withLook = (html: string) =>
  html
    .replace(THEME, () => `<style>${LOOK_FILES['styles/theme.css']}</style>`)
    .replace(SCENES, () => `<script type="module">${LOOK_FILES['scripts/scenes.js']}</script>`);

export const serveLook = (pathname: string) => {
  if (pathname === '/styles/theme.css') {
    return new Response(LOOK_FILES['styles/theme.css'], {
      headers: { 'Content-Type': 'text/css' },
    });
  }

  if (pathname === '/scripts/scenes.js') {
    return new Response(LOOK_FILES['scripts/scenes.js'], {
      headers: { 'Content-Type': 'text/javascript' },
    });
  }

  return undefined;
};
