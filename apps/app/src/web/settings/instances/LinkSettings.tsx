import type { LinkMember, LinkSync, LinkView } from '@visor/shared/link';
import { errorText } from '@visor/ui/api';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Button, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { InstanceName } from '@visor/ui/InstanceMark';
import { toast } from '@visor/ui/toast';
import { type FC, type ReactNode, useId, useState } from 'react';
import { Label, Switch, Text, TextField } from 'react-aria-components';

import { CopyCode } from '@/web/shared/CopyCode';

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

// The address other instances reach this one at; the Mac app's own page is only on this Mac.
const pageAddress = () =>
  typeof location !== 'undefined' && location.protocol === 'https:' ? location.origin : '';

type InviteProps = { address: string; label: string; children?: ReactNode };

// The group's other actions, like Restart all backends, share its row.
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
              { onError: (error) => toast.error("Couldn't make an invite code", { error }) },
            )
          }
        >
          {label}
        </Button>
      </div>
      {invite.data && (
        <CopyCode
          label="Invite code"
          code={invite.data.code}
          description="Paste it on the other instance within ten minutes."
        />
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
          data-setting-field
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

type MemberProps = {
  member: LinkMember;
  self: string;
  master: string;
  pending: boolean;
  status: string;
  canRestart: boolean;
  onRestart: () => void;
};

const Member: FC<MemberProps> = ({
  member,
  self,
  master,
  pending,
  status,
  canRestart,
  onRestart,
}) => {
  const lead = useSetLinkMaster();
  const remove = useRemoveLinkMember();
  const busy = pending || lead.isPending || remove.isPending;
  const leads = member.url === master;
  const here = member.url === self;
  const notes = [here && 'This instance', leads && 'Leads'].filter(Boolean).join(' · ');

  return (
    <li className="settings-member">
      <InstanceBadge {...member} />
      <span className="settings-member-name">
        <strong>{member.name}</strong>
        <span>
          {notes && `${notes} · `}
          <span role="status">{status}</span>
        </span>
      </span>
      <div className="settings-member-actions">
        <Button
          className="button button-quiet"
          isDisabled={busy || !canRestart}
          onPress={onRestart}
          aria-label={`Restart ${member.name} backend`}
        >
          Restart backend
        </Button>
        {!leads && (
          <Button
            className="button button-quiet"
            isDisabled={busy}
            onPress={() =>
              lead.mutate(
                { url: member.url },
                {
                  onError: (error) => toast.error(`Couldn't make ${member.name} lead`, { error }),
                },
              )
            }
          >
            Make it lead
          </Button>
        )}
        {!leads && (
          <Button
            className="button button-quiet settings-link-remove"
            isDisabled={busy}
            onPress={() =>
              remove.mutate(
                { url: member.url },
                {
                  onError: (error) =>
                    toast.error(
                      here ? "Couldn't leave the group" : `Couldn't remove ${member.name}`,
                      {
                        error,
                      },
                    ),
                },
              )
            }
          >
            {here ? 'Leave' : 'Remove'}
          </Button>
        )}
      </div>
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
      title={all ? 'Restart all linked backends?' : `Restart ${members?.[0]?.name ?? 'backend'}?`}
      confirmLabel={all ? 'Restart all backends' : 'Restart backend'}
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
      <p>
        Connected windows will briefly disconnect. Running conversations resume through Pi Durable
        after a safe shutdown. A backend that cannot close safely will not be replaced.
      </p>
      {all && (
        <p>
          Other instances restart one at a time, then this instance last. Unreachable instances are
          skipped and reported below. Keep this settings page open until the group finishes.
        </p>
      )}
    </ConfirmDialog>
  );
};

const backendNote = (
  url: string,
  backends: ReturnType<typeof useLinkedBackends>,
  restart: ReturnType<typeof useRestartLinkedBackends>,
) => {
  const progress = restart.progress[url];

  if (progress && (progress !== 'Connected' || restart.isPending)) return progress;

  const backend = backends.data?.find((item) => item.url === url)?.backend;

  if (backends.isError || (backends.data && !backend)) return 'Not reachable';

  if (backend?.error) return backend.error;

  if (backend?.restarting) return 'Restarting';

  if (!backend) return 'Checking connection…';

  return backend.available ? 'Connected' : 'Restart unavailable: update Visor or restart locally';
};

const SYNC_SWITCHES = [
  {
    key: 'todos',
    id: 'instances.syncTodos',
    label: 'Sync todos',
    description: 'Every linked instance keeps the same todos.',
  },
  {
    key: 'calendar',
    id: 'instances.syncCalendar',
    label: 'Sync the calendar',
    description:
      'Every linked instance keeps the same Visor events. Google Calendar needs nothing.',
  },
] as const;

// Group-wide, so each switch saves straight away like the rest of the group's choices.
const SyncSwitches: FC<{ reported: LinkSync }> = ({ reported }) => {
  const { sync, set } = useLinkSync(reported);

  return (
    <>
      {SYNC_SWITCHES.map((item) => (
        <Switch
          key={item.key}
          className="switch"
          data-setting-id={item.id}
          isSelected={sync[item.key]}
          onChange={(on) => set(item.key, on)}
          data-setting-field
        >
          <span className="settings-switch-label" data-setting-label>
            <strong>{item.label}</strong>
            <span>{item.description}</span>
          </span>
          <span className="switch-track" aria-hidden="true" />
        </Switch>
      ))}
      <p className="settings-section-description">
        Turning one on combines every instance&apos;s list. Nothing is deleted, so anything made on
        two instances shows twice until you remove one. Only the leader sends their reminders.
      </p>
    </>
  );
};

const LinkedGroup: FC<{ view: Extract<LinkView, { linked: true }> }> = ({ view }) => {
  const backends = useLinkedBackends(true);
  const restart = useRestartLinkedBackends(view.self);
  const [selected, setSelected] = useState<LinkMember[]>();

  return (
    <>
      {backends.error && (
        <ErrorNotice retry={() => void backends.refetch()}>
          Couldn’t check backends. {errorText(backends.error)}
        </ErrorNotice>
      )}
      <ul className="settings-members">
        {view.members.map((member) => {
          const backend = backends.data?.find((item) => item.url === member.url)?.backend;

          return (
            <Member
              key={member.url}
              member={member}
              self={view.self}
              master={view.master}
              pending={restart.isPending}
              status={backendNote(member.url, backends, restart)}
              canRestart={Boolean(backend?.available && !backend.restarting)}
              onRestart={() => setSelected([member])}
            />
          );
        })}
      </ul>
      <Invite address={view.self} label="Invite an instance">
        <Button
          className="button"
          isDisabled={restart.isPending || !backends.data?.some((item) => item.backend?.available)}
          onPress={() => setSelected(view.members)}
        >
          {restart.isPending ? 'Restarting backends…' : 'Restart all backends'}
        </Button>
      </Invite>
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
  // Where sharing on this network reaches this one, else the page's own HTTPS address.
  const address = typed ?? shared ?? pageAddress();

  return (
    <>
      <TextField
        className="field field-mono"
        value={address}
        onChange={setAddress}
        autoComplete="off"
        data-setting-field
      >
        <Label>This instance&apos;s address</Label>
        <Input placeholder="https://pi-mac.example.com" />
        <Text slot="description">Where the others reach this one, over HTTPS.</Text>
      </TextField>
      <Join address={address} />
      <Invite address={address} label="Or start a group here" />
    </>
  );
};

/**
 * Linking, inside Instances. Saves as it goes, apart from the Settings draft, since the group lives
 * on every linked instance.
 */
export const LinkSettings: FC = () => {
  const title = useId();
  const link = useLink();
  const view = link.data;

  return (
    <section
      className="settings-subsection"
      id="linked"
      data-setting-id="instances.links"
      aria-labelledby={title}
    >
      <h3 id={title}>Linked instances</h3>
      <p className="settings-section-description">
        They share your profile and preferences, and send notifications to the one that leads.
      </p>
      {link.error && <ErrorNotice>{errorText(link.error)}</ErrorNotice>}
      {!link.error && !view && <LinkBones />}
      {view?.linked === false && <Unlinked />}
      {view?.linked && <LinkedGroup view={view} />}
    </section>
  );
};
