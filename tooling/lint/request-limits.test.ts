import { expect, test } from 'bun:test';

import { findBareRequestLimits } from './request-limits';

test('flags request text cut to a bare number on the line that puts it in the body', () => {
  const text = [
    'val body = JSONObject().put("versionCode", versionCode)',
    'reason?.let { body.put("reason", it.take(200)) }',
    'device?.take(1_000)?.let { body.put("device", it) }',
  ].join('\n');

  expect(findBareRequestLimits(text)).toEqual([
    { line: 2, text: 'reason?.let { body.put("reason", it.take(200)) }' },
    { line: 3, text: 'device?.take(1_000)?.let { body.put("device", it) }' },
  ]);
});

test('lets a named limit and a cut away from a request body through', () => {
  const text = [
    'reason?.let { body.put("reason", it.take(FrameWire.UPDATE_REASON_MAX)) }',
    'val shown = entity.armModes.take(2)',
    'body.put("days", days)',
  ].join('\n');

  expect(findBareRequestLimits(text)).toEqual([]);
});
