import { useForm, useSelector } from '@tanstack/react-form';
import { useQuery } from '@tanstack/react-query';
import {
  AGENT_MCP_PATH,
  DEFAULT_MCP_TIER,
  MAX_MCP_CLIENT_NAME,
  MCP_TIER_INFO,
  McpClientNameSchema,
} from '@visor/shared/tools/agent-mcp';
import type { CreatedMcpClient, McpClient } from '@visor/shared/tools/agent-mcp';
import { MCP_TIERS } from '@visor/shared/tools/tool-catalog';
import type { McpTier } from '@visor/shared/tools/tool-catalog';
import { errorText } from '@visor/ui/api';
import { Input } from '@visor/ui/controls/controls';
import { useCopy } from '@visor/ui/controls/useCopy';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { displayTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { range, skeleton } from '@visor/ui/feedback/Skeleton';
import { draftForm, onDraftSubmit, resetDraft } from '@visor/ui/forms/form';
import { PasswordField } from '@visor/ui/forms/PasswordField';
import { Check, Copy, KeyRound, Trash2, TriangleAlert } from 'lucide-react';
import { useId, useState } from 'react';
import type { FC } from 'react';
import {
  Button,
  Form,
  Label,
  RadioButton,
  RadioField,
  RadioGroup,
  TextField,
} from 'react-aria-components';

import { OwnerUsername } from '~/web/auth/OwnerUsername';
import { HelpTip } from '~/web/settings/HelpTip';

import { mcpClientsQuery, useCreateMcpClient, useRevokeMcpClient } from './mcp-clients';
import { useRememberCounts, useRememberedCount } from './remembered-counts';
import { InlineBone } from './SettingsBones';

const COUNT = 'mcpClients';

type ClientRowProps = {
  client?: McpClient;
  onRemove: (client: McpClient) => void;
};

const ClientRow: FC<ClientRowProps> = ({ client, onRemove }) => (
  <li className="settings-link">
    <div className="settings-link-row">
      <div className="settings-link-name">
        <div className="mcp-client-title">
          <strong>{client ? client.name : <InlineBone chars={12} />}</strong>
          <span className="badge">
            {client ? MCP_TIER_INFO[client.tier].label : <InlineBone chars={4} />}
          </span>
        </div>
        <span>
          {client ? (
            <>
              Created {displayTime(client.createdAt)} ·{' '}
              {client.lastUsedAt ? `Last used ${displayTime(client.lastUsedAt)}` : 'Never used'}
            </>
          ) : (
            <InlineBone chars={28} />
          )}
        </span>
      </div>
      <Button
        className="button button-quiet settings-link-remove"
        aria-label={client ? `Remove ${client.name}` : undefined}
        isDisabled={!client}
        onPress={() => client && onRemove(client)}
      >
        <Trash2 size={15} aria-hidden="true" />
        Remove
      </Button>
    </div>
  </li>
);

type TokenPanelProps = { created: CreatedMcpClient; endpoint: string; onDone: () => void };

const TokenPanel: FC<TokenPanelProps> = ({ created, endpoint, onDone }) => {
  const { copied, copy } = useCopy();
  const title = useId();

  return (
    <section className="mcp-client-token" aria-labelledby={title}>
      <h3 id={title}>Token for {created.client.name}</h3>
      <div className="notice notice-warning" role="note">
        <TriangleAlert size={17} aria-hidden="true" />
        <div>Copy this token now. It will not be shown again.</div>
      </div>
      <dl className="mcp-client-connect">
        <dt>Token</dt>
        <dd>
          <code>{created.token}</code>
        </dd>
        <dt>Endpoint</dt>
        <dd>
          <code>{endpoint}</code>
        </dd>
        <dt>Header</dt>
        <dd>
          <code>{`Authorization: Bearer ${created.token}`}</code>
        </dd>
      </dl>
      <div className="settings-actions">
        <Button className="button" onPress={() => copy(created.token)}>
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy token'}
        </Button>
        <Button className="button button-primary" onPress={onDone}>
          Done
        </Button>
      </div>
    </section>
  );
};

type TierChoiceProps = { value: McpTier; onChange: (tier: McpTier) => void; isDisabled: boolean };

const TierChoice: FC<TierChoiceProps> = ({ value, onChange, isDisabled }) => (
  <RadioGroup
    className="field"
    value={value}
    onChange={(picked) => {
      const tier = MCP_TIERS.find((each) => each === picked);

      if (tier) onChange(tier);
    }}
    isDisabled={isDisabled}
  >
    <Label>Access</Label>
    {MCP_TIERS.map((tier) => (
      <RadioField key={tier} value={tier}>
        <RadioButton className="radio-row">
          <span className="radio-indicator" aria-hidden="true" />
          <span className="settings-link-name">
            <strong>{MCP_TIER_INFO[tier].label}</strong>
            <span>{MCP_TIER_INFO[tier].description}</span>
          </span>
        </RadioButton>
      </RadioField>
    ))}
  </RadioGroup>
);

type AddClientFormProps = { onCreated: (created: CreatedMcpClient) => void };

const AddClientForm: FC<AddClientFormProps> = ({ onCreated }) => {
  const create = useCreateMcpClient();

  const form = useForm({
    ...draftForm({ name: '', tier: DEFAULT_MCP_TIER, password: '' }, ({ name, password }) => {
      if (!McpClientNameSchema.safeParse(name).success) return 'Enter a name for the client.';

      return password ? undefined : 'Enter your current password.';
    }),
    onSubmit: async ({ value, formApi }) => {
      const created = await create.mutateAsync({
        name: value.name.trim(),
        tier: value.tier,
        password: value.password,
      });

      create.reset();
      resetDraft(formApi);
      onCreated(created);
    },
  });

  const canSubmit = useSelector(form.store, (state) => state.canSubmit);

  return (
    <Form className="mcp-client-add" onSubmit={onDraftSubmit(form)}>
      <form.Field name="name">
        {(field) => (
          <TextField
            className="field"
            value={field.state.value}
            onChange={field.handleChange}
            maxLength={MAX_MCP_CLIENT_NAME}
            isRequired
            isDisabled={create.isPending}
          >
            <Label>Client name</Label>
            <Input noPasswordManager placeholder="Claude Code" />
          </TextField>
        )}
      </form.Field>
      <form.Field name="tier">
        {(field) => (
          <TierChoice
            value={field.state.value}
            onChange={field.handleChange}
            isDisabled={create.isPending}
          />
        )}
      </form.Field>
      <OwnerUsername />
      <form.Field name="password">
        {(field) => (
          <PasswordField
            label="Current password"
            description="A token works without signing in, so it needs your password, not just this session."
            autoComplete="current-password"
            value={field.state.value}
            onChange={field.handleChange}
            isDisabled={create.isPending}
            isRequired
          />
        )}
      </form.Field>
      {Boolean(create.error) && <ErrorNotice>{errorText(create.error)}</ErrorNotice>}
      <div className="settings-actions">
        <Button
          className="button button-primary"
          type="submit"
          isDisabled={!canSubmit || create.isPending}
        >
          <KeyRound size={16} aria-hidden="true" />
          {create.isPending ? 'Creating...' : 'Create token'}
        </Button>
      </div>
    </Form>
  );
};

type ClientListProps = { onRemove: (client: McpClient) => void };

const ClientList: FC<ClientListProps> = ({ onRemove }) => {
  const clients = useQuery(mcpClientsQuery);
  const last = useRememberedCount(COUNT, 0);

  useRememberCounts(clients.data && { [COUNT]: clients.data.length });

  if (clients.error) {
    return (
      <ErrorNotice retry={() => void clients.refetch()}>{errorText(clients.error)}</ErrorNotice>
    );
  }

  if (!clients.data) {
    return last ? (
      <ul className="settings-links" {...skeleton('Loading MCP clients')}>
        {range(last).map((index) => (
          <ClientRow key={index} onRemove={onRemove} />
        ))}
      </ul>
    ) : (
      <p className="settings-section-description" {...skeleton('Loading MCP clients')}>
        <InlineBone chars={19} />
      </p>
    );
  }

  if (clients.data.length === 0) {
    return <p className="settings-section-description">No MCP clients yet.</p>;
  }

  return (
    <ul className="settings-links" aria-label="MCP clients">
      {clients.data.map((client) => (
        <ClientRow key={client.id} client={client} onRemove={onRemove} />
      ))}
    </ul>
  );
};

type RemoveClientDialogProps = { target: McpClient | null; onClose: () => void };

const RemoveClientDialog: FC<RemoveClientDialogProps> = ({ target, onClose }) => {
  const revoke = useRevokeMcpClient();

  const close = () => {
    revoke.reset();
    onClose();
  };

  return (
    <ConfirmDialog
      isOpen={target !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title="Remove MCP client"
      confirmLabel="Remove client"
      pendingLabel="Removing..."
      pending={revoke.isPending}
      error={revoke.error}
      onConfirm={() => {
        if (target) revoke.mutate(target.name, { onSuccess: close });
      }}
    >
      <p>
        Remove <strong>{target?.name}</strong>? Its token stops working, and it can no longer use
        Visor&apos;s tools.
      </p>
    </ConfirmDialog>
  );
};

export const McpClients: FC = () => {
  const [shown, setShown] = useState<{ created: CreatedMcpClient; endpoint: string } | null>(null);
  const [removing, setRemoving] = useState<McpClient | null>(null);

  return (
    <fieldset className="settings-section" data-setting-id="mcp.clients">
      <legend>MCP clients</legend>
      <div className="settings-control-help">
        <p className="settings-section-description">
          Let agents like Claude Code, Codex or Pi use Visor&apos;s tools over MCP, each with its
          own token. Changing your password removes every client.
        </p>
        <HelpTip label="About MCP clients">
          Each client gets a chat in Visor where its calls show. With no password set, run{' '}
          <code>visor mcp connect</code> to make one.
        </HelpTip>
      </div>
      <ClientList onRemove={setRemoving} />
      {shown && <TokenPanel {...shown} onDone={() => setShown(null)} />}
      <AddClientForm
        onCreated={(created) =>
          setShown({ created, endpoint: `${window.location.origin}${AGENT_MCP_PATH}` })
        }
      />
      <RemoveClientDialog target={removing} onClose={() => setRemoving(null)} />
    </fieldset>
  );
};
