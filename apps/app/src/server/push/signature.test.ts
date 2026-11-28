import { expect, it } from 'bun:test';

import type { ApnsSignedFields } from '@visor/shared/push';

import { createPushKey, signatureOf, signedText } from './signature';
import cases from './signature.fixtures.json' with { type: 'json' };

// The iPhone app's tests verify these same signatures, each computed once with openssl.
it('signs the fields a phone acts on as the phone will read them back', () => {
  for (const { name, pushKey, fields, text, sig } of cases) {
    expect(signedText(fields as ApnsSignedFields), name).toBe(text);
    expect(signatureOf(fields as ApnsSignedFields, pushKey), name).toBe(sig);
  }
});

it('signs differently when any field, or the key, differs', () => {
  const key = createPushKey();
  const fields = { exp: 1_795_000_000, key: 'PROJ-7', category: 'VISOR_APPROVAL', stage: 'plan' };
  const signed = signatureOf(fields, key);

  expect(Buffer.from(key, 'base64url')).toHaveLength(32);
  expect(signatureOf({ ...fields }, key)).toBe(signed);

  for (const other of [
    { ...fields, exp: fields.exp + 1 },
    { ...fields, key: 'PROJ-8' },
    { ...fields, stage: 'publish' },
    { ...fields, category: undefined },
    { ...fields, url: 'https://elsewhere.example.com/' },
  ])
    expect(signatureOf(other, key)).not.toBe(signed);

  expect(signatureOf(fields, createPushKey())).not.toBe(signed);
});
