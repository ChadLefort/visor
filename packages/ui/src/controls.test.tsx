import { expect, test } from 'bun:test';

import { renderToStaticMarkup } from 'react-dom/server';

import { Input, TextArea } from './controls';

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
