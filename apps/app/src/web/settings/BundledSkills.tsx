import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { SkillCheck } from '@visor/shared/setup';
import type { ManagedSkillStatus } from '@visor/shared/skills/managed-skills';
import { Button } from '@visor/ui/controls/controls';
import { toast } from '@visor/ui/toasts/toast';
import type { FC } from 'react';

import { summary } from './capability-list';
import { capabilitiesOptions, installBundledSkills, removeBundledSkills } from './data';
import { SettingsPanel } from './SettingsPanel';

const SETUP_SKILLS_KEY = ['setup', 'skills'] as const;

type SkillMutation = {
  kind: 'install' | 'remove';
  names: string[];
  force?: boolean;
  verb: string;
};

const useBundledSkillMutation = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: ({ kind, names, force }: SkillMutation) =>
      kind === 'install' ? installBundledSkills(names, force) : removeBundledSkills(names, force),
    onSuccess: (checks) => {
      client.setQueryData(SETUP_SKILLS_KEY, checks);
      void client.invalidateQueries({ queryKey: capabilitiesOptions.queryKey });
    },
    onError: (error, { verb }) => toast.error(`Couldn't ${verb}`, { error }),
  });
};

const statusLabel = (status: ManagedSkillStatus, check: SkillCheck) => {
  switch (status) {
    case 'current':
      return 'Up to date';
    case 'outdated':
      return 'Update available';
    case 'modified':
      return 'Edited locally';
    case 'linked':
      return check.linkTarget ? `Linked to ${check.linkTarget}` : 'Linked';
    case 'foreign':
      return 'Your own copy (unmanaged)';
    case 'missing':
      return 'Not installed';
    case 'unreadable':
      return check.error ? `Unreadable: ${check.error}` : 'Unreadable';
  }
};

const statusNote = (status: ManagedSkillStatus) => {
  switch (status) {
    case 'linked':
      return 'Symlinked from another directory, so Visor leaves it alone.';
    case 'modified':
      return 'Changed since Visor installed it. Reset restores the bundled files and keeps slash-only.';
    case 'foreign':
      return 'Not installed by Visor. Replace adopts it so future updates apply cleanly.';
    case 'outdated':
      return 'A newer copy is built into your visor CLI. Updating keeps your slash-only setting.';
    default:
      return undefined;
  }
};

type BundledSkillStatusProps = { check: SkillCheck; disabled: boolean };

export const BundledSkillStatus: FC<BundledSkillStatusProps> = ({ check, disabled }) => {
  const mutation = useBundledSkillMutation();
  const { status } = check;

  if (!status) return null;

  const busy = disabled || mutation.isPending;
  const note = statusNote(status);

  const run = (kind: 'install' | 'remove', label: string, force?: boolean) =>
    mutation.mutate({ kind, names: [check.name], force, verb: `${label} ${check.name}` });

  return (
    <div className="bundled-skill-status">
      <div className="bundled-skill-actions">
        <span>{statusLabel(status, check)}</span>
        {status === 'outdated' && (
          <Button className="button" isDisabled={busy} onPress={() => run('install', 'update')}>
            Update
          </Button>
        )}
        {status === 'modified' && (
          <Button
            className="button button-quiet"
            isDisabled={busy}
            onPress={() => run('install', 'reset', true)}
          >
            Reset to bundled
          </Button>
        )}
        {(status === 'foreign' || status === 'unreadable') && (
          <Button
            className="button button-quiet"
            isDisabled={busy}
            onPress={() => run('install', 'replace', true)}
          >
            Replace with bundled
          </Button>
        )}
        {(status === 'current' || status === 'outdated' || status === 'modified') && (
          <Button
            className="button button-quiet"
            isDisabled={busy}
            onPress={() => run('remove', 'remove', status === 'modified')}
          >
            Remove
          </Button>
        )}
      </div>
      {note && <p className="capability-fact-note">{note}</p>}
    </div>
  );
};

const rowDescription = (skill: SkillCheck) => {
  if (skill.status === 'unreadable') {
    return skill.error ? `Unreadable: ${skill.error}` : 'Existing entry could not be read.';
  }

  if (skill.status === 'foreign' && !skill.installed) {
    return 'A folder or file with this name exists without a SKILL.md.';
  }

  if (skill.status === 'outdated') {
    return `Update available · ${summary(skill.description)}`;
  }

  return summary(skill.description);
};

type BundledSkillRowProps = {
  skill: SkillCheck;
  busy: boolean;
  onAction: (skill: SkillCheck) => void;
};

const BundledSkillRow: FC<BundledSkillRowProps> = ({ skill, busy, onAction }) => {
  const needsReplace =
    skill.status === 'unreadable' || (skill.status === 'foreign' && !skill.installed);

  const label = skill.status === 'outdated' ? 'Update' : needsReplace ? 'Replace' : 'Install';

  return (
    <li className="bundled-skill-row">
      <div className="bundled-skill-meta">
        <div className="bundled-skill-title">
          <strong className="mono">{skill.name}</strong>
          {skill.origin === 'cli' && skill.cliName && (
            <span className="badge">{skill.cliName}</span>
          )}
        </div>
        <span className="bundled-skill-summary">{rowDescription(skill)}</span>
      </div>
      <Button
        className={needsReplace ? 'button button-quiet' : 'button'}
        aria-label={`${label} ${skill.name}`}
        isDisabled={busy}
        onPress={() => onAction(skill)}
      >
        {label}
      </Button>
    </li>
  );
};

const panelSummary = (missingCount: number, outdatedCount: number, blockedCount: number) =>
  [
    missingCount > 0 ? `${missingCount} not installed` : undefined,
    outdatedCount > 0
      ? `${outdatedCount} ${outdatedCount === 1 ? 'update' : 'updates'} available`
      : undefined,
    blockedCount > 0 ? `${blockedCount} blocked` : undefined,
  ]
    .filter(Boolean)
    .join(' · ');

type BundledSkillsPanelProps = { skills: readonly SkillCheck[]; disabled: boolean };

export const BundledSkillsPanel: FC<BundledSkillsPanelProps> = ({ skills, disabled }) => {
  const mutation = useBundledSkillMutation();
  const missing = skills.filter((skill) => skill.status === 'missing');
  const outdated = skills.filter((skill) => skill.status === 'outdated');

  const blocked = skills.filter(
    (skill) => skill.status === 'unreadable' || (skill.status === 'foreign' && !skill.installed),
  );

  const rows = [...outdated, ...missing, ...blocked];

  if (rows.length === 0) return null;

  const busy = disabled || mutation.isPending;

  return (
    <SettingsPanel
      title="Bundled skills"
      toolbar={
        <div className="bundled-skill-toolbar">
          <span className="settings-panel-count">
            {panelSummary(missing.length, outdated.length, blocked.length)}
          </span>
          <div className="bundled-skill-actions">
            {outdated.length > 0 && (
              <Button
                className="button"
                isDisabled={busy}
                onPress={() =>
                  mutation.mutate({
                    kind: 'install',
                    names: outdated.map((skill) => skill.name),
                    verb: 'update bundled skills',
                  })
                }
              >
                {outdated.length === 1 ? 'Update skill' : `Update all (${outdated.length})`}
              </Button>
            )}
            {missing.length > 0 && (
              <Button
                className="button button-quiet"
                isDisabled={busy}
                onPress={() =>
                  mutation.mutate({
                    kind: 'install',
                    names: missing.map((skill) => skill.name),
                    verb: 'install bundled skills',
                  })
                }
              >
                {missing.length === 1 ? 'Install missing' : `Install all (${missing.length})`}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <ul className="capability-list">
        {rows.map((skill) => (
          <BundledSkillRow
            key={skill.name}
            skill={skill}
            busy={busy}
            onAction={(target) => {
              const force =
                target.status === 'unreadable' ||
                (target.status === 'foreign' && !target.installed);

              const verb =
                target.status === 'outdated'
                  ? `update ${target.name}`
                  : force
                    ? `replace ${target.name}`
                    : `install ${target.name}`;

              mutation.mutate({ kind: 'install', names: [target.name], force, verb });
            }}
          />
        ))}
      </ul>
    </SettingsPanel>
  );
};
