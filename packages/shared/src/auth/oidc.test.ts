import { expect, test } from 'bun:test';

import { quickly } from '../time/quickly.fixture';
import {
  MICROSOFT_TENANT_ISSUER_ERROR,
  OIDC_PRESET_IDS,
  OidcConfigInputSchema,
  oidcDiscoveryUrl,
  oidcIssuerMatches,
  oidcPreset,
} from './oidc';
import type { OidcPresetId } from './oidc';

test('resolves known presets and falls back to custom for unknown ids', () => {
  for (const id of OIDC_PRESET_IDS) {
    expect(oidcPreset(id).id).toBe(id);
  }

  expect(oidcPreset('github').protocol).toBe('oauth2-github');
  expect(oidcPreset('microsoft').defaultIssuerUrl).toBe('');
  expect(oidcPreset('unknown-provider' as OidcPresetId).id).toBe('custom');
});

test('derives well-known discovery URLs without duplicating the suffix', () => {
  expect(oidcDiscoveryUrl('https://auth.example.com/application/o/visor/')).toBe(
    'https://auth.example.com/application/o/visor/.well-known/openid-configuration',
  );
  expect(oidcDiscoveryUrl('https://auth.example.com/.well-known/openid-configuration')).toBe(
    'https://auth.example.com/.well-known/openid-configuration',
  );
});

test('matches an issuer whatever slashes end it, and however many are inside', () => {
  const issuer = 'https://auth.example.com/application/o/visor';
  const slashes = '/'.repeat(50_000);

  expect(oidcIssuerMatches(`${issuer}/`, issuer)).toBe(true);
  expect(oidcIssuerMatches(`${issuer}/.well-known/openid-configuration`, `${issuer}//`)).toBe(true);
  expect(quickly(() => oidcIssuerMatches(issuer, `${issuer}${slashes}other`))).toBe(false);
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
