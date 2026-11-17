import { expect, it } from 'bun:test';

import { renderToStaticMarkup } from 'react-dom/server';

import { SettingsSaveBar } from './SaveBar';

it('names three unsaved settings without a serial comma', () => {
  const html = renderToStaticMarkup(
    <SettingsSaveBar
      saving={false}
      switching={false}
      dirty
      edited={['jiraBoard', 'managedPortRange', 'botChatRetentionDays']}
      editorEdited={false}
      saved={false}
      error={undefined}
      changedElsewhere={false}
      restartRequired={false}
      onCancel={() => {}}
      onSave={() => {}}
    />,
  );

  expect(html).toContain('Unsaved: Jira workflow, Ports and Keep bot chats (days)');
});
