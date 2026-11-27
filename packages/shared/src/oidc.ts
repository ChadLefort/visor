import * as z from 'zod/mini';

export const OIDC_PRESET_IDS = [
  'authentik',
  'authelia',
  'pocket-id',
  'keycloak',
  'zitadel',
  'okta',
  'google',
  'github',
  'microsoft',
  'custom',
] as const;

export type OidcPresetId = (typeof OIDC_PRESET_IDS)[number];

export const OidcPresetIdSchema = z.enum(OIDC_PRESET_IDS);

export type OidcPreset = {
  id: OidcPresetId;
  name: string;
  color: string;
  ink: '#ffffff';
  issuerPlaceholder: string;
  defaultIssuerUrl?: string;
  defaultScopes: readonly string[];
  protocol: 'oidc' | 'oauth2-github';
  /** Typical self-hosted or public IdP note shown under the issuer field. */
  issuerHint: string;
};

export const OIDC_PRESETS: readonly OidcPreset[] = [
  {
    id: 'authentik',
    name: 'Authentik',
    color: '#fd4b2d',
    ink: '#ffffff',
    issuerPlaceholder: 'https://auth.example.com/application/o/visor/',
    defaultScopes: ['openid', 'profile', 'email'],
    protocol: 'oidc',
    issuerHint: 'Application slug URL from Authentik Providers -> OpenID Configuration.',
  },
  {
    id: 'authelia',
    name: 'Authelia',
    color: '#2563eb',
    ink: '#ffffff',
    issuerPlaceholder: 'https://auth.example.com',
    defaultScopes: ['openid', 'profile', 'email'],
    protocol: 'oidc',
    issuerHint: 'Your Authelia root URL (discovery lives at /.well-known/openid-configuration).',
  },
  {
    id: 'pocket-id',
    name: 'Pocket ID',
    color: '#18181b',
    ink: '#ffffff',
    issuerPlaceholder: 'https://id.example.com',
    defaultScopes: ['openid', 'profile', 'email'],
    protocol: 'oidc',
    issuerHint: 'Your Pocket ID instance URL. Works with public PKCE clients too.',
  },
  {
    id: 'keycloak',
    name: 'Keycloak',
    color: '#008aaa',
    ink: '#ffffff',
    issuerPlaceholder: 'https://keycloak.example.com/realms/main',
    defaultScopes: ['openid', 'profile', 'email'],
    protocol: 'oidc',
    issuerHint: 'Realm URL ending in /realms/<realm-name>.',
  },
  {
    id: 'zitadel',
    name: 'Zitadel',
    color: '#ff206e',
    ink: '#ffffff',
    issuerPlaceholder: 'https://auth.example.com',
    defaultScopes: ['openid', 'profile', 'email'],
    protocol: 'oidc',
    issuerHint: 'Your Zitadel instance domain.',
  },
  {
    id: 'okta',
    name: 'Okta',
    color: '#007dc1',
    ink: '#ffffff',
    issuerPlaceholder: 'https://your-org.okta.com/oauth2/default',
    defaultScopes: ['openid', 'profile', 'email'],
    protocol: 'oidc',
    issuerHint: 'Okta organization or custom authorization server issuer URL.',
  },
  {
    id: 'google',
    name: 'Google',
    color: '#1a73e8',
    ink: '#ffffff',
    issuerPlaceholder: 'https://accounts.google.com',
    defaultIssuerUrl: 'https://accounts.google.com',
    defaultScopes: ['openid', 'profile', 'email'],
    protocol: 'oidc',
    issuerHint: 'Uses Google OpenID Connect (https://accounts.google.com).',
  },
  {
    id: 'github',
    name: 'GitHub',
    color: '#24292f',
    ink: '#ffffff',
    issuerPlaceholder: 'https://github.com',
    defaultIssuerUrl: 'https://github.com',
    defaultScopes: ['read:user', 'user:email'],
    protocol: 'oauth2-github',
    issuerHint: 'Uses GitHub OAuth App endpoints (https://github.com).',
  },
  {
    id: 'microsoft',
    name: 'Microsoft',
    color: '#0078d4',
    ink: '#ffffff',
    issuerPlaceholder: 'https://login.microsoftonline.com/<tenant-id>/v2.0',
    defaultIssuerUrl: '',
    defaultScopes: ['openid', 'profile', 'email'],
    protocol: 'oidc',
    issuerHint:
      'Enter your Microsoft Entra tenant GUID (not /common/, /organizations/, or /consumers/).',
  },
  {
    id: 'custom',
    name: 'SSO',
    color: '#4f46e5',
    ink: '#ffffff',
    issuerPlaceholder: 'https://idp.example.com',
    defaultScopes: ['openid', 'profile', 'email'],
    protocol: 'oidc',
    issuerHint: 'Any OpenID Connect provider serving /.well-known/openid-configuration.',
  },
] as const;

export const oidcPreset = (id: OidcPresetId): OidcPreset =>
  OIDC_PRESETS.find((preset) => preset.id === id) ?? OIDC_PRESETS[OIDC_PRESETS.length - 1]!;

export const oidcDiscoveryUrl = (issuerUrl: string) => {
  const trimmed = issuerUrl.trim().replace(/\/+$/, '');

  return trimmed.endsWith('/.well-known/openid-configuration')
    ? trimmed
    : `${trimmed}/.well-known/openid-configuration`;
};

const validHttpUrl = (value: string) => {
  try {
    const parsed = new URL(value);

    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

const MICROSOFT_MULTI_TENANT_SEGMENTS = new Set(['common', 'organizations', 'consumers']);

export const MICROSOFT_TENANT_ISSUER_ERROR =
  'Microsoft Entra requires a concrete tenant GUID issuer URL (not /common/, /organizations/, or /consumers/).';

export const isMicrosoftMultiTenantIssuer = (value: string): boolean => {
  try {
    const parsed = new URL(value.trim());

    if (parsed.hostname.toLowerCase() !== 'login.microsoftonline.com') return false;

    const [segment] = parsed.pathname.split('/').filter(Boolean);

    return segment !== undefined && MICROSOFT_MULTI_TENANT_SEGMENTS.has(segment.toLowerCase());
  } catch {
    return false;
  }
};

export const OIDC_FIELD_LIMITS = {
  issuerUrl: 512,
  displayName: 64,
  clientId: 256,
  clientSecret: 512,
  scope: 64,
} as const;

const OidcIssuerUrlSchema = z.string().check(
  z.trim(),
  z.minLength(1),
  z.maxLength(OIDC_FIELD_LIMITS.issuerUrl),
  z.refine(validHttpUrl, 'Enter a valid http(s) issuer URL.'),
  z.refine((value) => !isMicrosoftMultiTenantIssuer(value), MICROSOFT_TENANT_ISSUER_ERROR),
);

const OidcDisplayNameSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(OIDC_FIELD_LIMITS.displayName));

const OidcClientIdSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(OIDC_FIELD_LIMITS.clientId));

const OidcClientSecretSchema = z.string().check(z.maxLength(OIDC_FIELD_LIMITS.clientSecret));

const OidcScopesSchema = z.array(
  z.string().check(z.trim(), z.minLength(1), z.maxLength(OIDC_FIELD_LIMITS.scope)),
);

export const OidcConfigInputSchema = z.strictObject({
  preset: OidcPresetIdSchema,
  displayName: OidcDisplayNameSchema,
  issuerUrl: OidcIssuerUrlSchema,
  clientId: OidcClientIdSchema,
  clientSecret: z.optional(OidcClientSecretSchema),
  clearClientSecret: z.optional(z.boolean()),
  scopes: z.optional(OidcScopesSchema),
  enabled: z.optional(z.boolean()),
});

export type OidcConfigInput = z.infer<typeof OidcConfigInputSchema>;

/** Unauthenticated button metadata returned by GET /api/auth/methods. */
export const OidcPublicMethodSchema = z.strictObject({
  preset: OidcPresetIdSchema,
  displayName: z.string(),
  color: z.string(),
  ink: z.literal('#ffffff'),
});

export type OidcPublicMethod = z.infer<typeof OidcPublicMethodSchema>;

/** Authenticated, secret-redacted OIDC configuration state shown in Settings -> Account. */
export const OidcStatusSchema = z.strictObject({
  configured: z.boolean(),
  enabled: z.boolean(),
  linked: z.boolean(),
  preset: OidcPresetIdSchema,
  displayName: z.string(),
  issuerUrl: z.string(),
  clientId: z.string(),
  hasClientSecret: z.boolean(),
  scopes: z.array(z.string()),
  boundEmail: z.nullable(z.string()),
  boundSubject: z.nullable(z.string()),
  boundAt: z.nullable(z.number()),
});

export type OidcStatus = z.infer<typeof OidcStatusSchema>;

export const EMPTY_OIDC_STATUS: OidcStatus = {
  configured: false,
  enabled: false,
  linked: false,
  preset: 'authentik',
  displayName: 'Authentik',
  issuerUrl: '',
  clientId: '',
  hasClientSecret: false,
  scopes: ['openid', 'profile', 'email'],
  boundEmail: null,
  boundSubject: null,
  boundAt: null,
};
