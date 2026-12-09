import { expect, test } from 'bun:test';

import { runEditorCommand } from './editor-command';

test('an editor that cannot start says so', async () => {
  await expect(
    runEditorCommand({ binary: '/definitely-not-installed/pi-editor', args: [] }),
  ).rejects.toThrow('Could not launch');
});
