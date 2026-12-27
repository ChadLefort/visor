import type { BeszelSettingsView } from '@visor/shared/integrations/beszel';
import { CONNECTOR_WORDS } from '@visor/shared/integrations/connector-words';

import type { Connector, ConnectorUpdate, ConnectorViews } from './connector-hooks';

type FieldKey<K extends Connector> = keyof (typeof CONNECTOR_WORDS)[K]['fields'] & string;

export type ConnectorField<View> = {
  key: string;
  words: { title: string; prompt?: string; note: string };
  optional?: true;
} & (
  | { kind: 'text'; saved: (view: View) => string | undefined }
  | {
      kind: 'secret' | 'block';
      saved: (view: View) => boolean;
      kept?: (view: View) => string | undefined;
      verbatim?: true;
    }
);

type ConnectorForm<K extends Connector> = {
  fields: readonly (ConnectorField<ConnectorViews[K]> & { key: FieldKey<K> })[];
  update: (value: (key: FieldKey<K>) => string) => ConnectorUpdate<K>;
  remove: (view: ConnectorViews[K]) => ConnectorUpdate<K>;
  url?: (view: ConnectorViews[K]) => string | undefined;
};

const beszel = CONNECTOR_WORDS.beszel.fields;
const discord = CONNECTOR_WORDS.discord.fields;
const google = CONNECTOR_WORDS.google.fields;
const home = CONNECTOR_WORDS['home-assistant'].fields;
const immich = CONNECTOR_WORDS.immich.fields;
const vault = CONNECTOR_WORDS.vault.fields;

const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

const beszelToken = ({ expiresAt }: BeszelSettingsView) =>
  expiresAt && `Saved, good until ${day.format(new Date(expiresAt))}`;

export const CONNECTOR_FORMS: { [K in Connector]: ConnectorForm<K> } = {
  beszel: {
    fields: [
      { key: 'url', kind: 'text', words: beszel.url, saved: (view) => view.url },
      {
        key: 'token',
        kind: 'secret',
        words: beszel.token,
        saved: (view) => view.tokenSet,
        kept: beszelToken,
      },
    ],
    update: (value) => ({
      url: value('url'),
      ...(value('token') ? { token: value('token') } : {}),
    }),
    remove: () => ({ remove: true }),
    url: (view) => view.url,
  },
  discord: {
    fields: [
      { key: 'token', kind: 'secret', words: discord.token, saved: (view) => view.tokenSet },
      {
        key: 'homeChannel',
        kind: 'text',
        words: discord.homeChannel,
        saved: (view) => view.homeChannel,
        optional: true,
      },
    ],
    update: (value) => ({
      ...(value('token') ? { token: value('token') } : {}),
      ...(value('homeChannel') ? { homeChannel: value('homeChannel') } : {}),
    }),
    remove: () => ({ removeToken: true }),
  },
  google: {
    fields: [
      {
        key: 'credentials',
        kind: 'block',
        words: google.credentials,
        saved: (view) => view.credentialsSet,
      },
    ],
    update: (value) => ({ credentials: value('credentials') }),
    remove: () => ({ remove: true }),
  },
  'home-assistant': {
    fields: [
      { key: 'url', kind: 'text', words: home.url, saved: (view) => view.url },
      { key: 'token', kind: 'secret', words: home.token, saved: (view) => view.tokenSet },
    ],
    update: (value) => ({
      url: value('url'),
      ...(value('token') ? { token: value('token') } : {}),
    }),
    remove: (view) => ({ url: view.url ?? '', removeToken: true }),
    url: (view) => view.url,
  },
  immich: {
    fields: [
      { key: 'url', kind: 'text', words: immich.url, saved: (view) => view.url },
      { key: 'key', kind: 'secret', words: immich.key, saved: (view) => view.keySet },
    ],
    update: (value) => ({ url: value('url'), ...(value('key') ? { key: value('key') } : {}) }),
    remove: () => ({ remove: true }),
    url: (view) => view.url,
  },
  vault: {
    fields: [
      { key: 'url', kind: 'text', words: vault.url, saved: (view) => view.url },
      { key: 'clientId', kind: 'text', words: vault.clientId, saved: (view) => view.clientId },
      {
        key: 'clientSecret',
        kind: 'secret',
        words: vault.clientSecret,
        saved: (view) => view.secretSet,
      },
      {
        key: 'password',
        kind: 'secret',
        words: vault.password,
        saved: (view) => view.passwordSet,
        verbatim: true,
      },
      {
        key: 'collection',
        kind: 'text',
        words: vault.collection,
        saved: (view) => view.collection,
        optional: true,
      },
    ],
    update: (value) => ({
      url: value('url'),
      clientId: value('clientId'),
      ...(value('clientSecret') ? { clientSecret: value('clientSecret') } : {}),
      ...(value('password') ? { password: value('password') } : {}),
      collection: value('collection'),
    }),
    remove: () => ({ remove: true }),
    url: (view) => view.url,
  },
};

export type ConnectorDraft = Record<string, string>;

export const draftOf = <View>(
  fields: readonly ConnectorField<View>[],
  view: View,
): ConnectorDraft =>
  Object.fromEntries(
    fields.map((field) => [field.key, field.kind === 'text' ? (field.saved(view) ?? '') : '']),
  );

export const valueIn =
  <View>(fields: readonly ConnectorField<View>[], draft: ConnectorDraft) =>
  (key: string) => {
    const text = draft[key] ?? '';
    const verbatim = fields.some((field) => field.key === key && 'verbatim' in field);

    return verbatim ? text : text.trim();
  };

const originOf = (url: string | undefined) => (url ? URL.parse(url)?.origin : undefined);

export const isKept = <View>(
  field: ConnectorField<View>,
  fields: readonly ConnectorField<View>[],
  view: View,
  draft: ConnectorDraft,
) => {
  if (field.kind === 'text' || !field.saved(view)) return false;

  return fields.every(
    (each) =>
      each.kind !== 'text' ||
      each.key !== 'url' ||
      originOf(draft[each.key]?.trim()) === originOf(each.saved(view)),
  );
};

export const missingFrom = <View>(
  fields: readonly ConnectorField<View>[],
  view: View,
  draft: ConnectorDraft,
) => {
  const value = valueIn(fields, draft);

  return fields.find(
    (field) =>
      !field.optional &&
      !value(field.key) &&
      !(field.kind === 'secret' && isKept(field, fields, view, draft)),
  );
};
