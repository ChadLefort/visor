/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { BranchDetails } from './BranchDetails';

it("shows a VM chat's directory as the VM has it", async () => {
  await renderWebComponent(<BranchDetails ticketKey="chat-tests" path="/in-vm/repos/bookshop" />);
  expect(screen.getByText('/repos/bookshop')).toBeTruthy();
});
