import { capture, type CaptureOptions } from './capture';

// Settings injected for one command go, as a hook's would; where the owner's own config lives
// (GIT_CONFIG_GLOBAL, GIT_CONFIG_SYSTEM and GIT_CONFIG_NOSYSTEM) stays.
const GIT_OVERRIDES =
  /^GIT_(?:DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|IMPLICIT_WORK_TREE|GRAFT_FILE|SHALLOW_FILE|NO_REPLACE_OBJECTS|REPLACE_REF_BASE|PREFIX|INTERNAL_SUPER_PREFIX|NAMESPACE|EXEC_PATH|CEILING_DIRECTORIES|DISCOVERY_ACROSS_FILESYSTEM|EXTERNAL_DIFF|DIFF_OPTS|(?:LITERAL|GLOB|NOGLOB|ICASE)_PATHSPECS|CONFIG(?:_COUNT|_KEY_\d+|_VALUE_\d+|_PARAMETERS)?)$/;

export const gitEnvironment = (env: NodeJS.ProcessEnv = process.env): Record<string, string> => ({
  ...Object.fromEntries(
    Object.entries(env).filter(([key, value]) => value !== undefined && !GIT_OVERRIDES.test(key)),
  ),
  GIT_TERMINAL_PROMPT: '0',
  GIT_OPTIONAL_LOCKS: '0',
});

export const gitCommand = (args: readonly string[]) => [
  'git',
  '--no-pager',
  '--no-optional-locks',
  '-c',
  'core.fsmonitor=false',
  ...args,
];

export const captureGit = (args: readonly string[], options: Omit<CaptureOptions, 'env'>) =>
  capture(gitCommand(args), { ...options, env: gitEnvironment() });
