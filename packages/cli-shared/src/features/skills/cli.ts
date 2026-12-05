import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import { fail } from '@visor/cli-shared/cli/output';
import { errorMessage } from '@visor/cli-shared/error-message';
import { colors } from '@visor/cli-shared/theme/colors';
import { mergeSkillBundles } from '@visor/shared/skills/managed-skills';
import type {
  ManagedSkillStatus,
  SkillAction,
  SkillActionItem,
  SkillActionReport,
  SkillBundle,
  SkillCliIdentity,
  SkillStatusReport,
} from '@visor/shared/skills/managed-skills';
import { inspectSkills, removeSkills, setupSkills } from '@visor/shared/skills/managed-skills.node';
import { defineCommand } from 'citty';

import { loadBundledSkills } from './bundled';

export type SkillCommandOptions = {
  id: string;
  name?: string;
  skills?: () => Promise<readonly SkillBundle[]> | readonly SkillBundle[];
};

const TARGET_ARGS = {
  names: {
    type: 'positional',
    required: false,
    description: 'Skill names (defaults to all bundled skills)',
  },
  project: {
    type: 'boolean',
    description: 'Target ./.agents/skills in the current directory instead of ~/.agents/skills',
  },
  dir: {
    type: 'string',
    valueHint: 'path',
    description: 'Target a specific skills directory',
  },
  json: {
    type: 'boolean',
    description: 'Print the result as JSON',
  },
} as const;

const MUTATION_ARGS = {
  ...TARGET_ARGS,
  'dry-run': {
    type: 'boolean',
    description: 'Report what would change without changing files',
  },
  force: {
    type: 'boolean',
    description: 'Replace or remove edited, foreign, or symlinked skills',
  },
} as const;

const cliIdentity = (options: SkillCommandOptions): SkillCliIdentity => ({
  id: options.id,
  ...(options.name ? { name: options.name } : {}),
});

const cliLabel = (cli: SkillCliIdentity) => cli.name ?? cli.id;

const resolveCatalog = async (options: SkillCommandOptions) => {
  const extra = options.skills ? await options.skills() : [];

  return mergeSkillBundles(loadBundledSkills(), extra);
};

const resolveDirectory = (
  project?: boolean,
  dir?: string,
): { ok: true; directory: string } | { ok: false; error: string } => {
  if (project && dir) {
    return { ok: false, error: 'Pass either --project or --dir, not both.' };
  }

  if (dir) return { ok: true, directory: resolve(dir) };

  if (project) return { ok: true, directory: join(process.cwd(), '.agents', 'skills') };

  return { ok: true, directory: join(homedir(), '.agents', 'skills') };
};

const statusColor = (status: ManagedSkillStatus) => {
  switch (status) {
    case 'current':
      return colors.success;
    case 'outdated':
    case 'modified':
      return colors.warn;
    case 'linked':
      return colors.primary;
    case 'missing':
      return colors.muted;
    case 'foreign':
    case 'unreadable':
      return colors.error;
  }
};

const actionColor = (action: SkillAction) => {
  switch (action) {
    case 'installed':
    case 'updated':
    case 'replaced':
    case 'removed':
      return colors.success;
    case 'unchanged':
    case 'skipped':
      return colors.muted;
    case 'conflict':
      return colors.warn;
    case 'error':
      return colors.error;
  }
};

const actionLabel = (action: SkillAction, dryRun: boolean) => {
  if (!dryRun) return action;

  switch (action) {
    case 'installed':
      return 'would install';
    case 'updated':
      return 'would update';
    case 'replaced':
      return 'would replace';
    case 'removed':
      return 'would remove';
    default:
      return action;
  }
};

const columnWidth = (values: readonly string[], minimum: number) =>
  Math.max(minimum, ...values.map((value) => value.length));

const writeJson = (value: unknown) => {
  process.stdout.write(`${JSON.stringify(value)}\n`);
};

const printStatusReport = (report: SkillStatusReport) => {
  process.stdout.write(`${colors.secondary(report.folder)}\n`);

  if (report.skills.length === 0) {
    process.stdout.write(`  ${colors.muted('No bundled skills.')}\n`);

    return;
  }

  const nameWidth = columnWidth(
    report.skills.map(({ name }) => name),
    12,
  );

  for (const skill of report.skills) {
    const label = statusColor(skill.status)(skill.status.padEnd(11));
    const tag = skill.origin === 'cli' ? colors.muted(` [${cliLabel(report.cli)}]`) : '';

    const detail = skill.linkTarget
      ? colors.muted(` -> ${skill.linkTarget}`)
      : skill.error
        ? colors.muted(` (${skill.error})`)
        : skill.installedNewer
          ? colors.muted(' (installed by a newer visor)')
          : '';

    process.stdout.write(
      `  ${colors.text(skill.name.padEnd(nameWidth))}  ${label}${tag}${detail}\n`,
    );
  }
};

const printActionReport = (report: SkillActionReport) => {
  const header = report.dryRun ? `${report.folder} (dry run)` : report.folder;

  process.stdout.write(`${colors.secondary(header)}\n`);

  if (report.results.length === 0) {
    process.stdout.write(`  ${colors.muted('No bundled skills.')}\n`);

    return;
  }

  const nameWidth = columnWidth(
    report.results.map(({ name }) => name),
    12,
  );

  const labels = report.results.map(({ action }) => actionLabel(action, report.dryRun));
  const labelWidth = columnWidth(labels, 11);

  for (const [index, result] of report.results.entries()) {
    const text = labels[index] ?? result.action;
    const styled = actionColor(result.action)(text.padEnd(labelWidth));
    const tag = result.origin === 'cli' ? colors.muted(` [${cliLabel(report.cli)}]`) : '';
    const detail = result.reason ? colors.muted(` ${result.reason}`) : '';

    process.stdout.write(
      `  ${colors.text(result.name.padEnd(nameWidth))}  ${styled}${tag}${detail}\n`,
    );
  }
};

const exit = (code: number): never => process.exit(code);

const hasProblems = (results: readonly SkillActionItem[]) =>
  results.some(({ action }) => action === 'conflict' || action === 'error');

const positionalNames = (positionals: readonly string[]) =>
  positionals.map(String).filter((value) => value.length > 0);

const runTargetCommand = async (
  options: SkillCommandOptions,
  args: { _: string[]; project?: boolean; dir?: string; json?: boolean },
  run: (directory: string, catalog: readonly SkillBundle[], names: string[]) => Promise<number>,
) => {
  const target = resolveDirectory(args.project, args.dir);

  if (!target.ok) return exit(fail(target.error));

  try {
    const catalog = await resolveCatalog(options);
    const code = await run(target.directory, catalog, positionalNames(args._));

    return exit(code);
  } catch (error) {
    return exit(fail(errorMessage(error)));
  }
};

const statusSubcommand = (options: SkillCommandOptions) =>
  defineCommand({
    meta: { description: 'Report whether bundled skills are installed in .agents/skills' },
    args: TARGET_ARGS,
    run: ({ args }) =>
      runTargetCommand(options, args, async (directory, catalog, names) => {
        const report = await inspectSkills(directory, catalog, {
          ...(names.length ? { names } : {}),
          cli: cliIdentity(options),
        });

        if (args.json) writeJson(report);
        else printStatusReport(report);

        return 0;
      }),
  });

const mutationSubcommand = (
  options: SkillCommandOptions,
  spec: {
    description: string;
    forceDescription: string;
    mutate: typeof setupSkills;
  },
) =>
  defineCommand({
    meta: { description: spec.description },
    args: {
      ...MUTATION_ARGS,
      force: { type: 'boolean', description: spec.forceDescription },
    },
    run: ({ args }) =>
      runTargetCommand(options, args, async (directory, catalog, names) => {
        const report = await spec.mutate(directory, catalog, {
          ...(names.length ? { names } : {}),
          force: args.force,
          dryRun: args['dry-run'],
          cli: cliIdentity(options),
        });

        if (args.json) writeJson(report);
        else printActionReport(report);

        return hasProblems(report.results) ? 1 : 0;
      }),
  });

const setupSubcommand = (options: SkillCommandOptions) =>
  mutationSubcommand(options, {
    description: 'Install or update bundled skills in .agents/skills',
    forceDescription: 'Replace edited, foreign, or symlinked skills',
    mutate: setupSkills,
  });

const removeSubcommand = (options: SkillCommandOptions) =>
  mutationSubcommand(options, {
    description: 'Remove Visor-installed skills from .agents/skills',
    forceDescription: 'Remove skills that were edited since install',
    mutate: removeSkills,
  });

const showSubcommand = (options: SkillCommandOptions) =>
  defineCommand({
    meta: { description: "Print a bundled skill's SKILL.md or one of its reference files" },
    args: {
      name: { type: 'positional', required: false, description: 'Skill name' },
      file: {
        type: 'positional',
        required: false,
        description: 'Relative file inside the skill (default: SKILL.md)',
      },
      files: {
        type: 'boolean',
        description: 'List the bundled files in the skill instead of printing one',
      },
    },
    async run({ args }) {
      try {
        const catalog = await resolveCatalog(options);
        const available = catalog.map(({ name }) => name).join(', ');

        if (!args.name) {
          return exit(fail(`Name a skill to show. Available: ${available || 'none'}.`));
        }

        const skill = catalog.find((item) => item.name === args.name);

        if (!skill) {
          return exit(fail(`Unknown skill: ${args.name}. Available: ${available || 'none'}.`));
        }

        const files = Object.keys(skill.files).sort();

        if (args.files) {
          process.stdout.write(`${files.join('\n')}\n`);

          return exit(0);
        }

        const requested = args.file ?? 'SKILL.md';
        const content = Object.hasOwn(skill.files, requested) ? skill.files[requested] : undefined;

        if (content === undefined) {
          return exit(
            fail(`Skill ${skill.name} has no file ${requested}. Available: ${files.join(', ')}.`),
          );
        }

        process.stdout.write(content);

        return exit(0);
      } catch (error) {
        return exit(fail(errorMessage(error)));
      }
    },
  });

export const skillCommand = (options: SkillCommandOptions) =>
  defineCommand({
    meta: { description: 'Check, install, update, remove, or print bundled agent skills' },
    subCommands: {
      status: statusSubcommand(options),
      setup: setupSubcommand(options),
      remove: removeSubcommand(options),
      show: showSubcommand(options),
    },
  });
