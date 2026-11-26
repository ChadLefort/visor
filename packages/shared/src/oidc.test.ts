import { expect, test } from 'bun:test';

import { OIDC_PRESETS, OidcConfigInputSchema, oidcDiscoveryUrl, oidcPreset } from './oidc';

test('resolves OIDC presets including Authentik and custom fallback', () => {
  expect(oidcPreset('authentik')).toMatchObject({
    id: 'authentik',
    name: 'Authentik',
    color: '#fd4b2d',
    protocol: 'oidc',
  });
  expect(oidcPreset('github').protocol).toBe('oauth2-github');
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

test('validates OIDC configuration inputs', () => {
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
});
