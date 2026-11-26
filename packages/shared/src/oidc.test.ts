import { expect, test } from 'bun:test';

import {
  MICROSOFT_TENANT_ISSUER_ERROR,
  OIDC_PRESETS,
  OidcConfigInputSchema,
  oidcDiscoveryUrl,
  oidcPreset,
} from './oidc';

test('resolves OIDC presets including Authentik, Microsoft tenant requirement, and custom fallback', () => {
  expect(oidcPreset('authentik')).toMatchObject({
    id: 'authentik',
    name: 'Authentik',
    color: '#fd4b2d',
    protocol: 'oidc',
  });
  expect(oidcPreset('github').protocol).toBe('oauth2-github');
  expect(oidcPreset('microsoft')).toMatchObject({
    id: 'microsoft',
    defaultIssuerUrl: '',
    issuerPlaceholder: 'https://login.microsoftonline.com/<tenant-id>/v2.0',
  });
  expect(OIDC_PRESETS.length).toBeGreaterThanOrEqual(10);
});

test('derives well-known discovery URLs without duplicating the suffix', () => {
  expect(oidcDiscoveryUrl('https://auth.example.com/application/o/visor/')).toBe(
    'https://auth.example.com/application/o/visor/.well-known/openid-configuration',
  );
  expect(oidcDiscoveryUrl('https://auth.example.com/.well-known/openid-configuration')).toBe(
    'https://auth.example.com/.well-known/openid-configuration',
  );
});

test('validates OIDC configuration inputs and rejects Microsoft multi-tenant issuers', () => {
  const valid = OidcConfigInputSchema.safeParse({
    preset: 'authentik',
    displayName: 'Authentik',
    issuerUrl: 'https://auth.example.com/application/o/visor/',
    clientId: 'visor-client',
  });

  expect(valid.success).toBe(true);

  const invalid = OidcConfigInputSchema.safeParse({
    preset: 'authentik',
    displayName: 'Authentik',
    issuerUrl: 'javascript:alert(1)',
    clientId: 'visor-client',
  });

  expect(invalid.success).toBe(false);

  for (const segment of ['common', 'organizations', 'consumers']) {
    const multiTenant = OidcConfigInputSchema.safeParse({
      preset: 'microsoft',
      displayName: 'Microsoft',
      issuerUrl: `https://login.microsoftonline.com/${segment}/v2.0`,
      clientId: 'visor-client',
    });

    expect(multiTenant.success).toBe(false);

    if (!multiTenant.success) {
      expect(
        multiTenant.error.issues.some((i) => i.message === MICROSOFT_TENANT_ISSUER_ERROR),
      ).toBe(true);
    }
  }

  const validMicrosoft = OidcConfigInputSchema.safeParse({
    preset: 'microsoft',
    displayName: 'Microsoft',
    issuerUrl: 'https://login.microsoftonline.com/11111111-2222-3333-4444-555555555555/v2.0',
    clientId: 'visor-client',
  });

  expect(validMicrosoft.success).toBe(true);
});
