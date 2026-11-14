import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BeszelSettingsView } from '@visor/shared/integrations/beszel';
import type { DiscordSettingsView, DiscordUpdate } from '@visor/shared/integrations/discord';
import type { GoogleSettingsView } from '@visor/shared/integrations/google';
import type {
  HomeAssistantSettingsView,
  VoicePeRing,
} from '@visor/shared/integrations/home-assistant';
import type { ImmichSettingsView } from '@visor/shared/integrations/immich';
import type { VaultSettingsView } from '@visor/shared/integrations/vault';
import type { AgentSettings } from '@visor/shared/types';
import { call, errorText } from '@visor/ui/api';
import { onDraftSubmit } from '@visor/ui/form';
import { hc } from 'hono/client';
import { useState } from 'react';

import type { DiscordApp } from '@/server/discord/route';
import { refreshDashboard } from '@/web/data/update-dashboard';

import { useSaveGoogle } from './google-hooks';
import { useSaveHomeAssistant } from './home-assistant-hooks';
import { useSaveHub } from './hub-hooks';
import type { HubDraft } from './HubConnector';
import { useSaveVault } from './vault-hooks';

const DISCORD_KEY = ['discord'] as const;
const api = hc<DiscordApp>('/api');

/** Tokens are write-only: empty keeps the saved one, and `removeToken` drops it on save. */
export type DiscordDraft = { token: string; users: string; channel: string; removeToken: boolean };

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
  home: HomeDraft;
  vault: VaultDraft;
  google: GoogleDraft;
  immich: HubDraft;
};

type Saved = {
  beszel: BeszelSettingsView;
  discord: DiscordSettingsView;
  home: HomeAssistantSettingsView;
  vault: VaultSettingsView;
  google: GoogleSettingsView;
  immich: ImmichSettingsView;
};

export const useDiscord = () =>
  useQuery({
    queryKey: DISCORD_KEY,
    queryFn: ({ signal }) => call(api.discord.$get(undefined, { init: { signal } })),
  });

const useSaveDiscord = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (update: DiscordUpdate) => call(api.discord.$post({ json: update })),
    onSuccess: (saved) => {
      client.setQueryData(DISCORD_KEY, saved);
      void refreshDashboard(client);
    },
  });
};

const draftOf = ({ beszel, discord, home, vault, immich }: Saved): Draft => ({
  beszel: { url: beszel.url ?? '', secret: '', remove: false },
  discord: {
    token: '',
    users: discord.allowedUsers.join(', '),
    channel: discord.homeChannel ?? '',
    removeToken: false,
  },
  home: {
    url: home.url ?? '',
    token: '',
    removeToken: false,
    model: home.model ?? null,
    fast: home.fast,
    voicePe: home.voicePe,
  },
  vault: {
    url: vault.url ?? '',
    clientId: vault.clientId ?? '',
    secret: '',
    password: '',
    collection: vault.collection ?? '',
    remove: false,
  },
  google: { credentials: '', remove: false },
  immich: { url: immich.url ?? '', secret: '', remove: false },
});

const ids = (text: string) =>
  text
    .split(/[\s,]+/)
    .map((id) => id.trim())
    .filter(Boolean);

const token = ({ token: value, removeToken }: { token: string; removeToken: boolean }) => {
  if (removeToken) return { removeToken: true };

  return value.trim() ? { token: value.trim() } : {};
};

const discordUpdate = (draft: DiscordDraft) => ({
  ...token(draft),
  allowedUsers: ids(draft.users),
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

// A hub's address with its secret as the service takes it, or the order to disconnect.
const hubUpdate = <Secret extends object>(
  draft: HubDraft,
  secretOf: (secret: string) => Secret,
) => {
  if (draft.remove) return { remove: true } as const;

  const secret = draft.secret.trim();

  return { url: draft.url.trim(), ...(secret ? secretOf(secret) : {}) };
};

type Key = keyof Draft;

const KEYS: readonly Key[] = ['beszel', 'discord', 'google', 'home', 'immich', 'vault'];

type Settle = <K extends Key>(key: K, part: Draft[K]) => void;

// Saves only the connectors that changed, one at a time. Each one settles as soon as it's saved,
// so a later failure leaves the earlier ones matching what the server now holds.
const useSaveChanges = (saved: Saved) => {
  const beszel = useSaveHub('beszel');
  const discord = useSaveDiscord();
  const home = useSaveHomeAssistant();
  const vault = useSaveVault();
  const google = useSaveGoogle();
  const immich = useSaveHub('immich');

  return async (value: Draft, changed: (key: Key) => boolean, settle: Settle) => {
    const latest = { ...saved };

    const step = async <K extends Key>(key: K, save: () => Promise<Saved[K]>) => {
      if (!changed(key)) return;

      latest[key] = await save();
      settle(key, draftOf(latest)[key]);
    };

    await step('beszel', () => beszel.mutateAsync(hubUpdate(value.beszel, (token) => ({ token }))));
    await step('discord', () => discord.mutateAsync(discordUpdate(value.discord)));
    await step('google', () => google.mutateAsync(googleUpdate(value.google)));
    await step('home', () => home.mutateAsync(homeUpdate(value.home)));
    await step('immich', () => immich.mutateAsync(hubUpdate(value.immich, (key) => ({ key }))));
    await step('vault', () => vault.mutateAsync(vaultUpdate(value.vault)));
  };
};

// One draft for every connector, saved together like Settings; only what changed is sent. Each
// connector is one field, so the form knows which of them differ from what's saved.
export const useConnectorsDraft = (current: Saved) => {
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
        await saveChanges(
          value,
          (key) => formApi.getFieldMeta(key)?.isDefaultValue === false,
          (key, part) => {
            settled[key] = part;
          },
        );
        setSaved(true);
      } catch (failure) {
        setError(errorText(failure));
      }

      // What saved becomes the baseline, and the rest keeps what was typed.
      formApi.reset({ ...baseline, ...settled });

      for (const key of KEYS) if (!settled[key]) formApi.setFieldValue(key, value[key]);
    },
  });

  const value = useSelector(form.store, (state) => state.values);
  const dirty = useSelector(form.store, (state) => !state.isDefaultValue);
  const saving = useSelector(form.store, (state) => state.isSubmitting);

  const edited = () => {
    setSaved(false);
    setError(undefined);
  };

  return {
    value,
    dirty,
    saving,
    saved,
    error,
    changeBeszel: (patch: Partial<HubDraft>) => {
      edited();
      form.setFieldValue('beszel', (previous) => ({ ...previous, ...patch }));
    },
    changeDiscord: (patch: Partial<DiscordDraft>) => {
      edited();
      form.setFieldValue('discord', (previous) => ({ ...previous, ...patch }));
    },
    changeHome: (patch: Partial<HomeDraft>) => {
      edited();
      form.setFieldValue('home', (previous) => ({ ...previous, ...patch }));
    },
    changeGoogle: (patch: Partial<GoogleDraft>) => {
      edited();
      form.setFieldValue('google', (previous) => ({ ...previous, ...patch }));
    },
    changeImmich: (patch: Partial<HubDraft>) => {
      edited();
      form.setFieldValue('immich', (previous) => ({ ...previous, ...patch }));
    },
    changeVault: (patch: Partial<VaultDraft>) => {
      edited();
      form.setFieldValue('vault', (previous) => ({ ...previous, ...patch }));
    },
    discard: () => {
      edited();
      form.reset();
    },
    submit: onDraftSubmit(form),
  };
};
