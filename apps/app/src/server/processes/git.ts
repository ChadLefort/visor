import { capture, type CaptureOptions, captureRecords } from './capture';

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

// Diff also applies clean filters; --no-textconv alone does not stop those helpers. These options
// turn off every filter a checkout configures, read from `git config --null --name-only --list`.
export const filterOverrides = (configKeys: string) => {
  const filters = new Set(
    configKeys.split('\0').flatMap((key) => {
      const match = key.match(/^filter\.(.+)\.(?:clean|process|required)$/i);

      return match ? [match[1]] : [];
    }),
  );

  return [...filters].flatMap((filter) => [
    '-c',
    `filter.${filter}.clean=`,
    '-c',
    `filter.${filter}.process=`,
    '-c',
    `filter.${filter}.required=false`,
  ]);
};

/** `env` adds to the environment Git gets, like one command's GIT_REFLOG_ACTION. */
export const captureGit = (args: readonly string[], { env, ...options }: CaptureOptions) =>
  capture(gitCommand(args), { ...options, env: { ...gitEnvironment(), ...env } });

/** `captureRecords` for Git, as `captureGit` runs it. */
export const captureGitRecords = (
  args: readonly string[],
  separator: string,
  each: (record: string) => void,
  { env, ...options }: CaptureOptions,
) =>
  captureRecords(gitCommand(args), separator, each, {
    ...options,
    env: { ...gitEnvironment(), ...env },
  });
