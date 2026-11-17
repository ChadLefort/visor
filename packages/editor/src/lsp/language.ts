const LANGUAGES: Record<string, string> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'typescriptreact',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascriptreact',
  rs: 'rust',
  py: 'python',
  pyi: 'python',
  go: 'go',
  json: 'json',
  jsonc: 'jsonc',
  css: 'css',
  scss: 'scss',
  less: 'less',
  html: 'html',
  htm: 'html',
};

// JSON with comments in it, which the JSON server would otherwise mark as errors.
const COMMENTED_JSON = /(?:^|\/)(?:[jt]sconfig[^/]*|\.oxlintrc)\.json$/;

/** The language a language server knows a file by, if one could be here for it. */
export const lspLanguage = (path: string) => {
  if (COMMENTED_JSON.test(path)) return 'jsonc';

  const extension = /\.(\w+)$/.exec(path)?.[1] ?? '';

  return Object.hasOwn(LANGUAGES, extension) ? LANGUAGES[extension] : undefined;
};

const SERVERS: Record<string, string> = {
  typescriptreact: 'typescript',
  javascript: 'typescript',
  javascriptreact: 'typescript',
  jsonc: 'json',
  scss: 'css',
  less: 'css',
};

/** What to ask the backend for. It decides what that runs, if it's here at all. */
export const lspServerOf = (path: string) => {
  const language = lspLanguage(path);

  return language && (SERVERS[language] ?? language);
};

export const NO_SERVER = 'No language server for this file';
