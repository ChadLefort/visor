import { capture, captureRecords } from '~/lib/processes/capture';
import type { CaptureOptions } from '~/lib/processes/capture';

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

// Diff and status also apply clean filters; --no-textconv alone does not stop those helpers.
// Passing overrides via GIT_CONFIG_COUNT/KEY/VALUE avoids `-c key=value` splitting on `=` inside
// subsection names such as `[filter "a=b"]`.
export const filterOverrides = (
  configKeys: string,
  env?: Readonly<Record<string, string | undefined>>,
): Record<string, string> => {
  const base: Record<string, string> = {};

  if (env) {
    for (const [key, value] of Object.entries(env)) {
      if (value !== undefined) base[key] = value;
    }
  }

  const filters = new Set(
    configKeys.split('\0').flatMap((key) => {
      const match = key.match(/^filter\.(.+)\.(?:clean|process|required)$/i);

      return match ? [match[1]] : [];
    }),
  );

  if (filters.size === 0) return base;

  const rawCount = base.GIT_CONFIG_COUNT ?? '';
  let index = /^\d+$/.test(rawCount) ? Number(rawCount) : 0;

  for (const filter of filters) {
    for (const [setting, value] of [
      [`filter.${filter}.clean`, ''],
      [`filter.${filter}.process`, ''],
      [`filter.${filter}.required`, 'false'],
    ] as const) {
      base[`GIT_CONFIG_KEY_${index}`] = setting;
      base[`GIT_CONFIG_VALUE_${index}`] = value;
      index++;
    }
  }

  base.GIT_CONFIG_COUNT = String(index);

  return base;
};

export const captureGit = (args: readonly string[], { env, ...options }: CaptureOptions) =>
  capture(gitCommand(args), { ...options, env: { ...gitEnvironment(), ...env } });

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
