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

type PendingForce = {
  action: 'reset' | 'replace' | 'remove';
  kind: 'install' | 'remove';
  name: string;
};

const FORCE_LABELS = {
  reset: { title: 'Reset', confirmLabel: 'Reset', pendingLabel: 'Resetting…' },
  replace: { title: 'Replace', confirmLabel: 'Replace', pendingLabel: 'Replacing…' },
  remove: { title: 'Remove', confirmLabel: 'Remove', pendingLabel: 'Removing…' },
} as const;

const useBundledSkillMutation = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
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

const useForceConfirm = (mutation: ReturnType<typeof useBundledSkillMutation>) => {
  const [pending, setPending] = useState<PendingForce | null>(null);

  const ask = (next: PendingForce) => {
    mutation.reset();
    setPending(next);
  };

  const close = () => {
    mutation.reset();
    setPending(null);
  };

  const confirm = (target: PendingForce) => {
    mutation.mutate(
      {
        kind: target.kind,
        names: [target.name],
        force: true,
        verb: `${target.action} ${target.name}`,
      },
      { onSuccess: close },
    );
  };

  return { pending, ask, close, confirm };
};

const ForceSkillMessage: FC<{ pending: PendingForce }> = ({ pending }) => {
  const name = <strong className="mono">{pending.name}</strong>;

  return pending.action === 'remove' ? (
    <p>Your edits to {name} are deleted for good.</p>
  ) : (
    <p>The current {name} is deleted for good and replaced with Visor&apos;s bundled copy.</p>
  );
};

type ForceSkillDialogProps = {
  pending: PendingForce | null;
  busy: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: (target: PendingForce) => void;
};

const ForceSkillDialog: FC<ForceSkillDialogProps> = ({
  pending,
  busy,
  error,
  onClose,
  onConfirm,
}) => {
  const labels = pending ? FORCE_LABELS[pending.action] : FORCE_LABELS.replace;

  return (
    <ConfirmDialog
      isOpen={pending !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={pending ? `${labels.title} ${pending.name}?` : ''}
      confirmLabel={labels.confirmLabel}
      pendingLabel={labels.pendingLabel}
      pending={busy}
      error={error}
      onConfirm={() => {
        if (pending) onConfirm(pending);
      }}
    >
      {pending && <ForceSkillMessage pending={pending} />}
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
  const forceConfirm = useForceConfirm(mutation);
  const { status } = check;

  if (!status) return null;

  const busy = disabled || mutation.isPending;
  const note = statusNote(status);

  const run = (kind: 'install' | 'remove', label: string) =>
    mutation.mutate({ kind, names: [check.name], verb: `${label} ${check.name}` });

  const confirmForce = (action: PendingForce['action'], kind: 'install' | 'remove') =>
    forceConfirm.ask({ action, kind, name: check.name });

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
            onPress={() => confirmForce('reset', 'install')}
          >
            Reset to bundled
          </Button>
        )}
        {(status === 'foreign' || status === 'unreadable') && (
          <Button
            className="button button-quiet"
            isDisabled={busy}
            onPress={() => confirmForce('replace', 'install')}
          >
            Replace with bundled
          </Button>
        )}
        {(status === 'current' || status === 'outdated' || status === 'modified') && (
          <Button
            className="button button-quiet"
            isDisabled={busy}
            onPress={() =>
              status === 'modified' ? confirmForce('remove', 'remove') : run('remove', 'remove')
            }
          >
            Remove
          </Button>
        )}
      </div>
      {note && <p className="capability-fact-note">{note}</p>}
      <ForceSkillDialog
        pending={forceConfirm.pending}
        busy={mutation.isPending}
        error={mutation.error}
        onClose={forceConfirm.close}
        onConfirm={forceConfirm.confirm}
      />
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
  const forceConfirm = useForceConfirm(mutation);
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
      forceConfirm.ask({ action: 'replace', kind: 'install', name: target.name });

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
      <ForceSkillDialog
        pending={forceConfirm.pending}
        busy={mutation.isPending}
        error={mutation.error}
        onClose={forceConfirm.close}
        onConfirm={forceConfirm.confirm}
      />
    </SettingsPanel>
  );
};
