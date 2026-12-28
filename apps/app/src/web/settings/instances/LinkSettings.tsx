import { UPDATE_WORDS } from '@visor/shared/build/new-release';
import type { Updates } from '@visor/shared/build/new-release';
import {
  BACKEND_RESTART_WORDS as WORDS,
  backendNote,
  canRestart,
} from '@visor/shared/link/backend-restart';
import type { LinkMember, LinkSync, LinkView } from '@visor/shared/link/link';
import { LINK_HELP, LINK_SYNC, LINK_WORDS, withName } from '@visor/shared/link/link-words';
import { errorText } from '@visor/ui/api';
import { Input } from '@visor/ui/controls/controls';
import { useCopy } from '@visor/ui/controls/useCopy';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { InstanceBadge } from '@visor/ui/marks/InstanceBadge';
import { InstanceName } from '@visor/ui/marks/InstanceMark';
import { toast } from '@visor/ui/toasts/toast';
import { Check } from 'lucide-react';
import { useId, useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button, Label, Text, TextField } from 'react-aria-components';

import { CopyCode } from '~/web/shared/CopyCode';

import { HelpTip } from '../HelpTip';
import { useRememberCounts } from '../remembered-counts';
import { SettingSwitch } from '../SettingSwitch';
import { useStartUpdate, useUpdates, useWatchedUpdate } from '../updates/update-hooks';
import { UpdateBar } from '../updates/UpdateBar';
import { WindowCloses } from '../updates/WindowCloses';
import { INSTANCE_COUNT_KEYS } from './count-keys';
import {
  useInviteLink,
  useJoinLink,
  useLink,
  useLinkedBackends,
  useLinkSync,
  useRemoveLinkMember,
  useRestartLinkedBackends,
  useSetLinkMaster,
} from './link-hooks';
import { LinkBones } from './LinkSkeleton';
import { useSharing } from './sharing-hooks';

const pageAddress = () =>
  typeof location !== 'undefined' && location.protocol === 'https:' ? location.origin : '';

type InviteProps = { address: string; label: string; children?: ReactNode };

const Invite: FC<InviteProps> = ({ address, label, children }) => {
  const invite = useInviteLink();

  return (
    <>
      <div className="settings-actions">
        {children}
        <Button
          className="button"
          isDisabled={invite.isPending || !address}
          onPress={() =>
            invite.mutate(
              { origin: address },
              { onError: (error) => toast.error(LINK_WORDS.inviteFailed, { error }) },
            )
          }
        >
          {label}
        </Button>
      </div>
      {invite.data && (
        <CopyCode label="Invite code" code={invite.data.code} description={LINK_WORDS.inviteHelp} />
      )}
    </>
  );
};

const Join: FC<{ address: string }> = ({ address }) => {
  const [code, setCode] = useState('');
  const join = useJoinLink();

  return (
    <>
      <div className="settings-link-join">
        <TextField
          className="field field-mono"
          value={code}
          data-setting-id="instances.invite"
          onChange={setCode}
          isDisabled={join.isPending}
          autoComplete="off"
        >
          <Label>Invite code</Label>
          <Input placeholder="From the instance that leads" />
        </TextField>
        <Button
          className="button"
          isDisabled={join.isPending || !code.trim() || !address}
          onPress={() => join.mutate({ code: code.trim(), origin: address })}
        >
          {join.isPending ? 'Joining...' : 'Join'}
        </Button>
      </div>
      {join.error && <ErrorNotice>{errorText(join.error)}</ErrorNotice>}
    </>
  );
};

const CopyCommand: FC<{ command: string; name: string }> = ({ command, name }) => {
  const { copied, copy } = useCopy();

  return (
    <Button
      className="button button-quiet"
      onPress={() => copy(command)}
      aria-label={copied ? undefined : `${UPDATE_WORDS.copy} for ${name}`}
    >
      {copied ? UPDATE_WORDS.copied : UPDATE_WORDS.copy}
    </Button>
  );
};

type MemberNameProps = Pick<MemberProps, 'status' | 'update' | 'watched'> & {
  name: string;
  notes: string;
};

const MemberName: FC<MemberNameProps> = ({ name, notes, status, update, watched }) => (
  <span className="settings-member-name">
    <strong>{name}</strong>
    <span>
      {notes && `${notes} · `}
      {watched && update?.state === 'updated' && (
        <Check size={14} className="settings-member-done" aria-hidden="true" />
      )}
      <span role={update?.state === 'updating' ? undefined : 'status'}>{status}</span>
    </span>
  </span>
);

type RemoveMemberProps = {
  member: LinkMember;
  here: boolean;
  busy: boolean;
  remove: ReturnType<typeof useRemoveLinkMember>;
};

const RemoveMember: FC<RemoveMemberProps> = ({ member, here, busy, remove }) => (
  <Button
    className="button button-quiet settings-link-remove"
    isDisabled={busy}
    onPress={() =>
      remove.mutate(
        { url: member.url },
        {
          onError: (error) =>
            toast.error(
              here ? LINK_WORDS.leaveFailed : withName(LINK_WORDS.removeFailed, member.name),
              { error },
            ),
        },
      )
    }
  >
    {here ? LINK_WORDS.leave : LINK_WORDS.remove}
  </Button>
);

type MemberProps = {
  member: LinkMember;
  self: string;
  master: string;
  pending: boolean;
  alone: boolean;
  status: string;
  update?: Updates['machines'][number];
  watched: boolean;
  canRestart: boolean;
  onRestart: () => void;
};

const Member: FC<MemberProps> = ({
  member,
  self,
  master,
  pending,
  alone,
  status,
  update,
  watched,
  canRestart,
  onRestart,
}) => {
  const lead = useSetLinkMaster();
  const remove = useRemoveLinkMember();
  const busy = pending || lead.isPending || remove.isPending;
  const leads = member.url === master;
  const here = member.url === self;
  const notes = [here && LINK_WORDS.here, leads && LINK_WORDS.leads].filter(Boolean).join(' · ');

  return (
    <li className="settings-member">
      <InstanceBadge {...member} />
      <MemberName
        name={member.name}
        notes={notes}
        status={status}
        update={update}
        watched={watched}
      />
      <div className="settings-member-actions">
        {update?.command && <CopyCommand command={update.command} name={member.name} />}
        <Button
          className="button button-quiet"
          isDisabled={busy || !canRestart}
          onPress={onRestart}
          aria-label={`Restart backend on ${member.name}`}
        >
          {WORDS.restartOne}
        </Button>
        {!leads && (
          <Button
            className="button button-quiet"
            isDisabled={busy}
            onPress={() =>
              lead.mutate(
                { url: member.url },
                {
                  onError: (error) =>
                    toast.error(withName(LINK_WORDS.leadFailed, member.name), { error }),
                },
              )
            }
          >
            {LINK_WORDS.lead}
          </Button>
        )}
        {(!leads || alone) && (
          <RemoveMember member={member} here={here} busy={busy} remove={remove} />
        )}
      </div>
      {watched && <UpdateBar name={member.name} machine={update} />}
    </li>
  );
};

type RestartConfirmationProps = {
  members?: LinkMember[];
  total: number;
  onCancel: () => void;
  onConfirm: (urls: string[]) => void;
};

const RestartConfirmation: FC<RestartConfirmationProps> = ({
  members,
  total,
  onCancel,
  onConfirm,
}) => {
  const all = members?.length === total && total > 1;

  return (
    <ConfirmDialog
      isOpen={Boolean(members)}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      title={
        all
          ? WORDS.confirmAll
          : WORDS.confirmOne.replace('{name}', () => members?.[0]?.name ?? 'backend')
      }
      confirmLabel={all ? WORDS.restartAll : WORDS.restartOne}
      pendingLabel="Restarting…"
      pending={false}
      tone="primary"
      onConfirm={() => {
        onConfirm(members?.map((member) => member.url) ?? []);
      }}
    >
      <p className="settings-restart-names">
        {members?.map((member) => (
          <InstanceName key={member.url} {...member} />
        ))}
      </p>
      <p>{WORDS.confirmBody}</p>
      {all && <p>{WORDS.confirmAllNote}</p>}
    </ConfirmDialog>
  );
};

const SyncSwitches: FC<{ reported: LinkSync }> = ({ reported }) => {
  const { sync, set } = useLinkSync(reported);

  return (
    <>
      {LINK_SYNC.switches.map((item) => (
        <SettingSwitch
          label={item.label}
          settingId={item.id}
          key={item.key}
          isSelected={sync[item.key]}
          onChange={(on) => set(item.key, on)}
        />
      ))}
      <p className="settings-section-description">{LINK_SYNC.note}</p>
    </>
  );
};

const LinkedGroup: FC<{ view: Extract<LinkView, { linked: true }> }> = ({ view }) => {
  const updates = useUpdates().data;
  const watched = useWatchedUpdate(updates);
  const backends = useLinkedBackends(!updates?.running);
  const restart = useRestartLinkedBackends(view.self);
  const update = useStartUpdate();
  const busy = restart.isPending || Boolean(updates?.running);
  const [selected, setSelected] = useState<LinkMember[]>();
  const read = backends.isError ? 'failed' : backends.data ? 'read' : 'loading';

  return (
    <>
      {backends.error && (
        <ErrorNotice retry={() => void backends.refetch()}>
          {LINK_WORDS.backendsFailed} {errorText(backends.error)}
        </ErrorNotice>
      )}
      <ul className="settings-members">
        {view.members.map((member) => {
          const backend = backends.data?.find((item) => item.url === member.url)?.backend;
          const machine = updates?.machines.find((item) => item.url === member.url);

          return (
            <Member
              key={member.url}
              member={member}
              self={view.self}
              master={view.master}
              pending={busy}
              alone={view.members.length === 1}
              status={backendNote({
                progress: restart.progress[member.url],
                pending: restart.isPending,
                read,
                backend,
                update: machine && {
                  note: machine.note,
                  failed: machine.state === 'failed',
                  running: Boolean(updates?.running),
                },
              })}
              update={machine}
              watched={watched}
              canRestart={canRestart(backend)}
              onRestart={() => setSelected([member])}
            />
          );
        })}
      </ul>
      <Invite address={view.self} label={LINK_WORDS.invite}>
        <Button
          className="button"
          isDisabled={busy || update.isPending}
          onPress={() => update.mutate()}
        >
          {updates?.running ? UPDATE_WORDS.running : UPDATE_WORDS.all}
        </Button>
        <Button
          className="button"
          isDisabled={busy || !backends.data?.some((item) => item.backend?.available)}
          onPress={() => setSelected(view.members)}
        >
          {restart.isPending ? WORDS.restartingAll : WORDS.restartAll}
        </Button>
      </Invite>
      <p className="settings-section-description">{UPDATE_WORDS.about}</p>
      <WindowCloses running={updates?.running === true} />
      <SyncSwitches reported={view.sync} />
      <RestartConfirmation
        members={selected}
        total={view.members.length}
        onCancel={() => setSelected(undefined)}
        onConfirm={(urls) => {
          setSelected(undefined);
          restart.mutate(urls);
        }}
      />
    </>
  );
};

const Unlinked: FC = () => {
  const shared = useSharing().data?.url;
  const [typed, setAddress] = useState<string>();
  const address = typed ?? shared ?? pageAddress();

  return (
    <>
      <TextField
        className="field field-mono"
        value={address}
        onChange={setAddress}
        autoComplete="off"
      >
        <Label>This instance&apos;s address</Label>
        <Input placeholder="https://pi-mac.example.com" />
        <Text slot="description">Over HTTPS.</Text>
      </TextField>
      <Join address={address} />
      <Invite address={address} label="Or start a group here" />
    </>
  );
};

export const LinkSettings: FC = () => {
  const title = useId();
  const link = useLink();
  const view = link.data;

  useRememberCounts(
    view && { [INSTANCE_COUNT_KEYS.linkMembers]: view.linked ? view.members.length : 0 },
  );

  return (
    <section
      className="settings-subsection"
      id="linked"
      data-setting-id="instances.links"
      aria-labelledby={title}
    >
      <div className="settings-control-help">
        <h3 id={title}>{LINK_WORDS.title}</h3>
        <HelpTip label={LINK_HELP.label}>
          <p>{LINK_HELP.body}</p>
          <a href={LINK_HELP.url} target="_blank" rel="noopener noreferrer">
            {LINK_HELP.link}
          </a>
        </HelpTip>
      </div>
      <p className="settings-section-description">{LINK_WORDS.about}</p>
      {link.error && <ErrorNotice>{errorText(link.error)}</ErrorNotice>}
      {!link.error && !view && <LinkBones />}
      {view?.linked === false && <Unlinked />}
      {view?.linked && <LinkedGroup view={view} />}
    </section>
  );
};
