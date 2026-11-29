import { expect, test } from 'bun:test';

import { readableProviderError } from './provider-error';

test("a provider's JSON error reads as its status and message", () => {
  const raw =
    '400 {"type":"error","error":{"type":"invalid_request_error","message":"The image was specified using the image/webp media type"},"request_id":"req_1"}';

  expect(readableProviderError(raw)).toBe(
    '400: The image was specified using the image/webp media type',
  );
});

test('anything else comes back as it was', () => {
  for (const raw of ['Connection reset', '500 {not json}', '429 {"detail":"slow down"}']) {
    expect(readableProviderError(raw)).toBe(raw);
  }
});
