import { offers } from '@visor/shared/cli/cli-capabilities';
import type { SkillChecks } from '@visor/shared/setup';
import {
  SkillActionReportSchema,
  SkillStatusReportSchema,
} from '@visor/shared/skills/managed-skills';
import type { SkillActionReport, SkillStatusReport } from '@visor/shared/skills/managed-skills';
import {
  inspectSkills,
  readSkillDirectory,
  removeSkills,
  setupSkills,
} from '@visor/shared/skills/managed-skills.node';

import type { CliCapabilitiesReader } from '~/server/cli/capabilities';
import { cliExecutable } from '~/server/cli/executable';
import { abbreviateHome } from '~/server/files/paths';
import { capture } from '~/server/processes/capture';
import { homeDirectory } from '~/server/runtime/home';

const CLI_SKILL_TIMEOUT_MS = 10_000;
const CLI_SKILL_MAX_BUFFER = 1024 * 1024;

const cliDisplayName = (cli: SkillStatusReport['cli']) =>
  cli.name ?? (cli.id === 'default' ? 'Visor' : cli.id);

const toSkillChecks = (
  report: Pick<SkillStatusReport, 'folder' | 'cli' | 'skills'>,
): SkillChecks => ({
  folder: report.folder,
  skills: report.skills.map((skill) => ({
    name: skill.name,
    description: skill.description,
    installed: skill.installed,
    status: skill.status,
    origin: skill.origin,
    ...(skill.origin === 'cli' ? { cliName: cliDisplayName(report.cli) } : {}),
    ...(skill.linkTarget ? { linkTarget: skill.linkTarget } : {}),
    ...(skill.error ? { error: skill.error } : {}),
  })),
});

const parseJsonLine = (stdout: string) => {
  const line = stdout.trim().split('\n').at(-1);

  if (!line) return undefined;

  try {
    return JSON.parse(line) as unknown;
  } catch {
    return undefined;
  }
};

const assertInstallReport = (report: SkillActionReport) => {
  const byName = new Map(report.skills.map((skill) => [skill.name, skill]));
  const blocked: string[] = [];
  const modified: string[] = [];
  const unreadable: string[] = [];
  let failed = false;

  for (const result of report.results) {
    if (result.action === 'error') {
      failed = true;
      continue;
    }

    if (result.action !== 'conflict') continue;

    if (result.before === 'foreign') {
      if (!byName.get(result.name)?.installed) blocked.push(result.name);

      continue;
    }

    if (result.before === 'modified') modified.push(result.name);
    else unreadable.push(result.name);
  }

  if (blocked.length) {
    throw new Error(
      `Your skills directory already has ${blocked.sort().join(', ')}, which Visor can't read as a skill. Move it aside, then install again.`,
    );
  }

  if (modified.length) {
    throw new Error(
      `${modified.sort().join(', ')} changed since install. Replace it to overwrite your edits.`,
    );
  }

  if (unreadable.length) {
    throw new Error(
      `Visor can't read ${unreadable.sort().join(', ')} in your skills directory. Move it aside or replace it.`,
    );
  }

  if (failed) {
    throw new Error("Some skills couldn't be copied into your skills directory.");
  }
};

const assertRemoveReport = (report: SkillActionReport) => {
  const modified = report.results
    .filter((result) => result.action === 'conflict')
    .map((result) => result.name);

  if (modified.length) {
    throw new Error(
      `${modified.sort().join(', ')} changed since install. Confirm removal to delete your edits.`,
    );
  }

  const skipped = report.results
    .filter((result) => result.action === 'skipped')
    .map((result) => result.name);

  if (skipped.length) {
    throw new Error(
      `${skipped.sort().join(', ')} wasn't installed by Visor, so Visor left it alone.`,
    );
  }

  if (report.results.some((result) => result.action === 'error')) {
    throw new Error("Some skills couldn't be removed from your skills directory.");
  }
};

export const checkSkills = async (
  directory: string,
  bundled?: string,
  home = homeDirectory(),
): Promise<SkillChecks> => {
  const shown = abbreviateHome(directory, home);

  if (!bundled) return { folder: shown, skills: [] };

  const bundles = readSkillDirectory(bundled);

  return toSkillChecks(await inspectSkills(directory, bundles, { home }));
};

const mutateBundledSkills = async (
  directory: string,
  bundled: string | undefined,
  names: string[],
  options: { force?: boolean; home?: string },
  mutate: typeof setupSkills,
  assertReport: (report: SkillActionReport) => void,
): Promise<SkillChecks> => {
  if (!bundled) throw new Error("This app doesn't carry any skills.");

  const home = options.home ?? homeDirectory();

  if (names.length === 0) return checkSkills(directory, bundled, home);

  const bundles = readSkillDirectory(bundled);
  const report = await mutate(directory, bundles, { names, force: options.force, home });

  assertReport(report);

  return toSkillChecks(report);
};

export const installSkills = (
  directory: string,
  bundled: string | undefined,
  names: string[],
  options: { force?: boolean; home?: string } = {},
): Promise<SkillChecks> =>
  mutateBundledSkills(directory, bundled, names, options, setupSkills, assertInstallReport);

export const removeInstalledSkills = (
  directory: string,
  bundled: string | undefined,
  names: string[],
  options: { force?: boolean; home?: string } = {},
): Promise<SkillChecks> =>
  mutateBundledSkills(directory, bundled, names, options, removeSkills, assertRemoveReport);

export type CliSkillCapture = (
  command: string[],
) => Promise<{ ok: boolean; stdout: string; stderr: string }>;

export type SkillManager = {
  check: (directory: string) => Promise<SkillChecks>;
  install: (directory: string, names: string[], force?: boolean) => Promise<SkillChecks>;
  remove: (directory: string, names: string[], force?: boolean) => Promise<SkillChecks>;
};

const defaultCapture: CliSkillCapture = (command) =>
  capture(command, {
    timeout: CLI_SKILL_TIMEOUT_MS,
    maxBuffer: CLI_SKILL_MAX_BUFFER,
  });

export const createCliSkills = (
  cliCapabilities: CliCapabilitiesReader,
  find: () => string = () => cliExecutable(),
  run: CliSkillCapture = defaultCapture,
): SkillManager & { available: () => Promise<boolean> } => {
  const available = async () => offers(await cliCapabilities(), 'skills');

  const execStatus = async (directory: string) => {
    const result = await run([find(), 'skill', 'status', '--dir', directory, '--json']);
    const parsed = SkillStatusReportSchema.safeParse(parseJsonLine(result.stdout));

    if (!result.ok || !parsed.success) {
      throw new Error(result.stderr.trim() || 'visor skill status failed.');
    }

    return toSkillChecks(parsed.data);
  };

  const execMutation = async (
    verb: 'setup' | 'remove',
    directory: string,
    names: string[],
    force?: boolean,
  ) => {
    if (names.length === 0) return execStatus(directory);

    const args = [
      find(),
      'skill',
      verb,
      '--dir',
      directory,
      ...(force ? ['--force'] : []),
      '--json',
      '--',
      ...names,
    ];

    const result = await run(args);
    const parsed = SkillActionReportSchema.safeParse(parseJsonLine(result.stdout));

    if (!parsed.success) {
      throw new Error(result.stderr.trim() || `visor skill ${verb} failed.`);
    }

    if (verb === 'setup') assertInstallReport(parsed.data);
    else assertRemoveReport(parsed.data);

    return toSkillChecks(parsed.data);
  };

  return {
    available,
    check: execStatus,
    install: (directory, names, force) => execMutation('setup', directory, names, force),
    remove: (directory, names, force) => execMutation('remove', directory, names, force),
  };
};

export const createSkillManager = (
  bundled: string | undefined,
  cli?: ReturnType<typeof createCliSkills>,
): SkillManager => ({
  check: async (directory) =>
    cli && (await cli.available()) ? cli.check(directory) : checkSkills(directory, bundled),
  install: async (directory, names, force) =>
    cli && (await cli.available())
      ? cli.install(directory, names, force)
      : installSkills(directory, bundled, names, { force }),
  remove: async (directory, names, force) =>
    cli && (await cli.available())
      ? cli.remove(directory, names, force)
      : removeInstalledSkills(directory, bundled, names, { force }),
});
