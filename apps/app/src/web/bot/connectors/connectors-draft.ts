import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { VoicePeRing } from '@visor/shared/integrations/home-assistant';
import type { AgentSettings } from '@visor/shared/models/model-options';
import { errorText } from '@visor/ui/api';
import { onDraftSubmit, submitDraft } from '@visor/ui/forms/form';
import { useState } from 'react';

import { CONNECTOR_IDS, saveConnector } from './connector-hooks';
import type { Connector, ConnectorUpdate, ConnectorViews } from './connector-hooks';
import type { ConnectorForm } from './ConnectorSection';
import type { HubDraft } from './HubConnector';

/** Tokens are write-only: empty keeps the saved one, and `removeToken` drops it on save. */
export type DiscordDraft = { token: string; channel: string; removeToken: boolean };

/** `model: null` starts Home Assistant chats on Pi's default model. */
export type HomeDraft = {
  url: string;
  token: string;
  removeToken: boolean;
  model: AgentSettings | null;
  fast: boolean;
  voicePe: VoicePeRing;
};

/** Secrets are write-only like tokens: empty keeps the saved one; `remove` disconnects on save. */
export type VaultDraft = {
  url: string;
  clientId: string;
  secret: string;
  password: string;
  collection: string;
  remove: boolean;
};

/** The pasted gws export is write-only; `remove` disconnects on save. */
export type GoogleDraft = { credentials: string; remove: boolean };

type Draft = {
  beszel: HubDraft;
  discord: DiscordDraft;
  google: GoogleDraft;
  'home-assistant': HomeDraft;
  immich: HubDraft;
  vault: VaultDraft;
};

const token = ({ token: value, removeToken }: { token: string; removeToken: boolean }) => {
  if (removeToken) return { removeToken: true };

  return value.trim() ? { token: value.trim() } : {};
};

const discordUpdate = (draft: DiscordDraft) => ({
  ...token(draft),
  ...(draft.channel.trim() ? { homeChannel: draft.channel.trim() } : {}),
});

const homeUpdate = (draft: HomeDraft) => ({
  url: draft.url.trim(),
  ...token(draft),
  model: draft.model,
  fast: draft.fast,
  voicePe: draft.voicePe,
});

const vaultUpdate = (draft: VaultDraft) => {
  if (draft.remove) return { remove: true } as const;

  return {
    url: draft.url.trim(),
    ...(draft.clientId.trim() ? { clientId: draft.clientId.trim() } : {}),
    ...(draft.secret.trim() ? { clientSecret: draft.secret.trim() } : {}),
    ...(draft.password ? { password: draft.password } : {}),
    collection: draft.collection.trim(),
  };
};

const googleUpdate = (draft: GoogleDraft) =>
  draft.remove ? ({ remove: true } as const) : { credentials: draft.credentials.trim() };

const hubUpdate = <Secret extends object>(
  draft: HubDraft,
  secretOf: (secret: string) => Secret,
) => {
  if (draft.remove) return { remove: true } as const;

  const secret = draft.secret.trim();

  return { url: draft.url.trim(), ...(secret ? secretOf(secret) : {}) };
};

const hubDraft = ({ url }: { url?: string }): HubDraft => ({
  url: url ?? '',
  secret: '',
  remove: false,
});

type Shape<K extends Connector> = {
  draft: (view: ConnectorViews[K]) => Draft[K];
  update: (draft: Draft[K]) => ConnectorUpdate<K>;
};

const SHAPES: { [K in Connector]: Shape<K> } = {
  beszel: { draft: hubDraft, update: (draft) => hubUpdate(draft, (token) => ({ token })) },
  discord: {
    draft: (view) => ({ token: '', channel: view.homeChannel ?? '', removeToken: false }),
    update: discordUpdate,
  },
  google: { draft: () => ({ credentials: '', remove: false }), update: googleUpdate },
  'home-assistant': {
    draft: (view) => ({
      url: view.url ?? '',
      token: '',
      removeToken: false,
      model: view.model ?? null,
      fast: view.fast,
      voicePe: view.voicePe,
    }),
    update: homeUpdate,
  },
  immich: { draft: hubDraft, update: (draft) => hubUpdate(draft, (key) => ({ key })) },
  vault: {
    draft: (view) => ({
      url: view.url ?? '',
      clientId: view.clientId ?? '',
      secret: '',
      password: '',
      collection: view.collection ?? '',
      remove: false,
    }),
    update: vaultUpdate,
  },
};

const partOf = <K extends Connector>(views: ConnectorViews, key: K) =>
  SHAPES[key].draft(views[key]);

const draftOf = (views: ConnectorViews) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Object.fromEntries can't return a mapped type, and partOf gives each key in CONNECTOR_IDS its own part.
  Object.fromEntries(CONNECTOR_IDS.map((key) => [key, partOf(views, key)])) as Draft;

type SaveRun = {
  value: Draft;
  changed: (key: Connector) => boolean;
  settle: <K extends Connector>(key: K, part: Draft[K]) => void;
};

// Saves only the connectors that changed, one at a time. Each one settles as soon as it's saved,
// so a later failure leaves the earlier ones matching what the server now holds.
const useSaveChanges = (saved: ConnectorViews) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: async ({ value, changed, settle }: SaveRun) => {
      const latest = { ...saved };

      const step = async <K extends Connector>(key: K) => {
        if (!changed(key)) return;

        latest[key] = await saveConnector(client, key, SHAPES[key].update(value[key]));
        settle(key, partOf(latest, key));
      };

      // oxlint-disable-next-line react-doctor/async-await-in-loop -- One at a time, so a failure leaves the earlier saves settled.
      for (const key of CONNECTOR_IDS) await step(key);
    },
  }).mutateAsync;
};

export const useConnectorsDraft = (current: ConnectorViews) => {
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string>();
  const saveChanges = useSaveChanges(current);

  const form = useForm({
    defaultValues: draftOf(current),
    onSubmit: async ({ value, formApi }) => {
      if (formApi.state.isDefaultValue) return;

      const baseline = formApi.options.defaultValues ?? value;
      const settled: Partial<Draft> = {};

      setError(undefined);

      try {
        await saveChanges({
          value,
          changed: (key) => formApi.getFieldMeta(key)?.isDefaultValue === false,
          settle: (key, part) => {
            settled[key] = part;
          },
        });
        setSaved(true);
      } catch (error) {
        setError(errorText(error));
      }

      formApi.reset({ ...baseline, ...settled });

      for (const key of CONNECTOR_IDS) if (!settled[key]) formApi.setFieldValue(key, value[key]);
    },
  });

  const dirty = useSelector(form.store, (state) => !state.isDefaultValue);
  const saving = useSelector(form.store, (state) => state.isSubmitting);
  const value = useSelector(form.store, (state) => state.values);
  const connectorForm: ConnectorForm = { onSubmit: onDraftSubmit(form), canSave: dirty && !saving };

  const edited = () => {
    setSaved(false);
    setError(undefined);
  };

  return {
    dirty,
    saving,
    saved,
    error,
    part: <K extends Connector>(key: K) => ({
      value: value[key],
      onChange: (patch: Partial<Draft[K]>) => {
        edited();
        form.setFieldValue(key, (previous) => ({ ...previous, ...patch }));
      },
      disabled: saving,
      form: connectorForm,
    }),
    discard: () => {
      edited();
      form.reset();
    },
    save: () => submitDraft(form),
  };
};
