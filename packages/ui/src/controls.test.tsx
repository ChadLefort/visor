import { expect, test } from 'bun:test';

import { RadioGroup } from 'react-aria-components';
import { renderToStaticMarkup } from 'react-dom/server';

import { Input, Segment, TextArea } from './controls';

const IGNORED = ['data-bwignore', 'data-1p-ignore', 'data-lpignore', 'data-form-type'];

test('fields work with password managers unless they say they are search or code', () => {
  const field = renderToStaticMarkup(<Input aria-label="Vault address" />);
  const notes = renderToStaticMarkup(<TextArea aria-label="Credentials" />);
  const search = renderToStaticMarkup(<Input aria-label="Search" noPasswordManager />);

  for (const attribute of IGNORED) {
    expect(field).not.toContain(attribute);
    expect(notes).not.toContain(attribute);
    expect(search).toContain(attribute);
  }
});

// A radio doesn't tell an indicator inside it that it's picked, so Segment says so itself.
test('a segmented choice draws its sliding highlight in the picked segment alone', () => {
  const markup = renderToStaticMarkup(
    <RadioGroup aria-label="View" value="b">
      <Segment value="a">A</Segment>
      <Segment value="b">B</Segment>
    </RadioGroup>,
  );

  expect(markup.match(/segment-indicator/g)).toHaveLength(1);
  expect(markup.indexOf('segment-indicator')).toBeGreaterThan(markup.indexOf('value="b"'));
});
