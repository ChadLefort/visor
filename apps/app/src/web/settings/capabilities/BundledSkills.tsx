import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { SkillCheck } from '@visor/shared/setup/setup';
import type { ManagedSkillStatus } from '@visor/shared/skills/managed-skills';
import { summary } from '@visor/shared/tools/capabilities';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { toast } from '@visor/ui/toasts/toast';
import { useState } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { installSkills, removeSkills, SKILLS_KEY } from '~/web/setup/api';

import { capabilitiesOptions } from '../data';
import { SettingsPanel } from '../SettingsPanel';

type SkillMutation = {
  kind: 'install' | 'remove';
  names: string[];
  force?: boolean;
  verb: string;
};

type ForceAction = 'reset' | 'replace' | 'remove';

const FORCE_LABELS = {
  reset: { label: 'Reset', pendingLabel: 'Resetting…' },
  replace: { label: 'Replace', pendingLabel: 'Replacing…' },
  remove: { label: 'Remove', pendingLabel: 'Removing…' },
} as const;

const useBundledSkillMutation = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: ({ kind, names, force }: SkillMutation) =>
      kind === 'install' ? installSkills(names, force) : removeSkills(names, force),
    onSuccess: (checks) => {
      client.setQueryData(SKILLS_KEY, checks);
      void client.invalidateQueries({ queryKey: capabilitiesOptions.queryKey });
    },
    onError: (error, { force, verb }) => {
      if (!force) toast.error(`Couldn't ${verb}`, { error });
    },
  });
};

type ForceSkillDialogProps = { action: ForceAction; name: string; onClose: () => void };

const ForceSkillDialog: FC<ForceSkillDialogProps> = ({ action, name, onClose }) => {
  const mutation = useBundledSkillMutation();
  const { label, pendingLabel } = FORCE_LABELS[action];
  const skill = <strong className="mono">{name}</strong>;

  return (
    <ConfirmDialog
      isOpen
      onOpenChange={onClose}
      title={`${label} ${name}?`}
      confirmLabel={label}
      pendingLabel={pendingLabel}
      action={mutation}
      onConfirm={() =>
        mutation.mutate(
          {
            kind: action === 'remove' ? 'remove' : 'install',
            names: [name],
            force: true,
            verb: `${action} ${name}`,
          },
          { onSuccess: onClose },
        )
      }
    >
      {action === 'remove' ? (
        <p>Your edits to {skill} are deleted for good.</p>
      ) : (
        <p>The current {skill} is deleted for good and replaced with Visor&apos;s bundled copy.</p>
      )}
    </ConfirmDialog>
  );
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
  const [force, setForce] = useState<ForceAction>();
  const { status } = check;

  if (!status) return null;

  const busy = disabled || mutation.isPending;
  const note = statusNote(status);

  const run = (kind: 'install' | 'remove', label: string) =>
    mutation.mutate({ kind, names: [check.name], verb: `${label} ${check.name}` });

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
            onPress={() => setForce('reset')}
          >
            Reset to bundled
          </Button>
        )}
        {(status === 'foreign' || status === 'unreadable') && (
          <Button
            className="button button-quiet"
            isDisabled={busy}
            onPress={() => setForce('replace')}
          >
            Replace with bundled
          </Button>
        )}
        {(status === 'current' || status === 'outdated' || status === 'modified') && (
          <Button
            className="button button-quiet"
            isDisabled={busy}
            onPress={() => (status === 'modified' ? setForce('remove') : run('remove', 'remove'))}
          >
            Remove
          </Button>
        )}
      </div>
      {note && <p className="capability-fact-note">{note}</p>}
      {force && (
        <ForceSkillDialog action={force} name={check.name} onClose={() => setForce(undefined)} />
      )}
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

const isBlockedSkill = (skill: SkillCheck) =>
  skill.status === 'unreadable' || (skill.status === 'foreign' && !skill.installed);

const BundledSkillRow: FC<BundledSkillRowProps> = ({ skill, busy, onAction }) => {
  const needsReplace = isBlockedSkill(skill);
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

type BundledSkillsToolbarProps = {
  missingCount: number;
  outdatedCount: number;
  blockedCount: number;
  busy: boolean;
  onUpdateAll: () => void;
  onInstallAll: () => void;
};

const BundledSkillsToolbar: FC<BundledSkillsToolbarProps> = ({
  missingCount,
  outdatedCount,
  blockedCount,
  busy,
  onUpdateAll,
  onInstallAll,
}) => (
  <div className="bundled-skill-toolbar">
    <span className="settings-panel-count">
      {panelSummary(missingCount, outdatedCount, blockedCount)}
    </span>
    <div className="bundled-skill-actions">
      {outdatedCount > 0 && (
        <Button className="button" isDisabled={busy} onPress={onUpdateAll}>
          {outdatedCount === 1 ? 'Update skill' : `Update all (${outdatedCount})`}
        </Button>
      )}
      {missingCount > 0 && (
        <Button className="button button-quiet" isDisabled={busy} onPress={onInstallAll}>
          {missingCount === 1 ? 'Install missing' : `Install all (${missingCount})`}
        </Button>
      )}
    </div>
  </div>
);

type BundledSkillsPanelProps = { skills: readonly SkillCheck[]; disabled: boolean };

export const BundledSkillsPanel: FC<BundledSkillsPanelProps> = ({ skills, disabled }) => {
  const mutation = useBundledSkillMutation();
  const [replacing, setReplacing] = useState<string>();
  const missing = skills.filter((skill) => skill.status === 'missing');
  const outdated = skills.filter((skill) => skill.status === 'outdated');
  const blocked = skills.filter(isBlockedSkill);
  const rows = [...outdated, ...missing, ...blocked];

  if (rows.length === 0) return null;

  const busy = disabled || mutation.isPending;

  const installMany = (targets: readonly SkillCheck[], verb: string) =>
    mutation.mutate({ kind: 'install', names: targets.map((skill) => skill.name), verb });

  const handleRowAction = (target: SkillCheck) => {
    if (isBlockedSkill(target)) {
      setReplacing(target.name);

      return;
    }

    const verb = target.status === 'outdated' ? `update ${target.name}` : `install ${target.name}`;

    mutation.mutate({ kind: 'install', names: [target.name], verb });
  };

  return (
    <SettingsPanel
      title="Bundled skills"
      toolbar={
        <BundledSkillsToolbar
          missingCount={missing.length}
          outdatedCount={outdated.length}
          blockedCount={blocked.length}
          busy={busy}
          onUpdateAll={() => installMany(outdated, 'update bundled skills')}
          onInstallAll={() => installMany(missing, 'install bundled skills')}
        />
      }
    >
      <ul className="capability-list">
        {rows.map((skill) => (
          <BundledSkillRow key={skill.name} skill={skill} busy={busy} onAction={handleRowAction} />
        ))}
      </ul>
      {replacing && (
        <ForceSkillDialog
          action="replace"
          name={replacing}
          onClose={() => setReplacing(undefined)}
        />
      )}
    </SettingsPanel>
  );
};
