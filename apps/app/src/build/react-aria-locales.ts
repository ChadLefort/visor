import type { Plugin } from 'vite';

const INTL_STRINGS =
  /\/node_modules\/(?:react-aria|react-aria-components|react-stately)\/dist\/private\/(?:[^/]+\/)?intlStrings\.m?js(?:\?.*)?$/;

const EN_US_IMPORT = /import\s+[\w$]+\s+from\s+(['"])([^'"]*\/en-US\.m?js)\1;/;

const CHANGED = 'React Aria locale exports changed; review react-aria-locales.ts.';

const pruneReactAriaLocales = (source: string, id: string) => {
  if (!INTL_STRINGS.test(id)) return;

  const match = EN_US_IMPORT.exec(source);

  if (!match?.[2]) throw new Error(`${CHANGED} (${id})`);

  return {
    code: `import enUS from ${JSON.stringify(match[2])};\nexport default { 'en-US': enUS };\n`,
    map: null,
  };
};

export const reactAriaEnglishOnly = (): Plugin => ({
  name: 'visor-react-aria-english-only',
  enforce: 'pre',
  transform: {
    filter: { id: INTL_STRINGS },
    handler: pruneReactAriaLocales,
  },
});
