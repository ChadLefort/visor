import { EditorIcon } from '@visor/editor/open-in/EditorIcon';
import type { useEditorPreferences } from '@visor/editor/open-in/preferences';
import { editorSettings } from '@visor/editor/settings/store';
import { EditorIdSchema, editorInfo, EDITORS } from '@visor/shared/code/editor';
import type { EditorHost, EditorId } from '@visor/shared/code/editor';
import { errorText } from '@visor/ui/api';
import { Input, Segment } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import type { FC } from 'react';
import { Label, RadioGroup, SwitchButton, SwitchField, TextField } from 'react-aria-components';
import * as z from 'zod/mini';
import { useStore } from 'zustand';
import './assets/editor.css';
import { AutosaveChoice } from './AutosaveChoice';
import { CopilotDownload } from './CopilotDownload';
import { EditorViewSwitches } from './EditorViewSwitches';
import { LanguageSettings } from './LanguageSettings';
import { VimMappingSettings } from './VimMappingSettings';

type EditorSettingsProps = {
  editor: ReturnType<typeof useEditorPreferences>;
  saving: boolean;
};

const InAppEditorSwitch: FC = () => {
  const enabled = useStore(editorSettings, ({ inApp }) => inApp);

  return (
    <SwitchField isSelected={enabled} onChange={(inApp) => editorSettings.setState({ inApp })}>
      <SwitchButton className="switch" data-setting-id="editor.enabled" data-setting-field>
        <span className="settings-switch-label" data-setting-label>
          <strong>Edit files in Visor</strong>
          <span>
            Edit files in the Code view instead of your installed editor. When it's off, you can
            still read files and comment on them for an agent.
          </span>
        </span>
        <span className="switch-track" aria-hidden="true" />
      </SwitchButton>
    </SwitchField>
  );
};

const FormatOnSaveSwitch: FC = () => {
  const enabled = useStore(editorSettings, ({ formatOnSave }) => formatOnSave);

  return (
    <SwitchField
      isSelected={enabled}
      onChange={(formatOnSave) => editorSettings.setState({ formatOnSave })}
    >
      <SwitchButton className="switch" data-setting-id="editor.formatOnSave" data-setting-field>
        <span className="settings-switch-label" data-setting-label>
          <strong>Format on save</strong>
          <span>
            Saving runs Bun's formatter with the project's own settings, and skips projects that
            have none.
          </span>
        </span>
        <span className="switch-track" aria-hidden="true" />
      </SwitchButton>
    </SwitchField>
  );
};

const CopilotSwitch: FC = () => {
  const enabled = useStore(editorSettings, ({ copilot }) => copilot);

  return (
    <SwitchField isSelected={enabled} onChange={(copilot) => editorSettings.setState({ copilot })}>
      <SwitchButton className="switch" data-setting-id="editor.copilot" data-setting-field>
        <span className="settings-switch-label" data-setting-label>
          <strong>Copilot suggestions</strong>
          <span>
            Inline suggestions from this machine's Copilot sign-in. Copilot sends what you type to
            GitHub.
          </span>
        </span>
        <span className="switch-track" aria-hidden="true" />
      </SwitchButton>
    </SwitchField>
  );
};

export const EditorSettings: FC<EditorSettingsProps> = ({ editor, saving }) => {
  const inApp = useStore(editorSettings, ({ inApp }) => inApp);
  const copilot = useStore(editorSettings, ({ copilot }) => copilot);

  return (
    <fieldset className="settings-section" disabled={saving}>
      <legend>Editor</legend>
      <p className="settings-section-description">Saved on this computer only.</p>
      <InAppEditorSwitch />
      {inApp && <FormatOnSaveSwitch />}
      {inApp && <AutosaveChoice />}
      {inApp && <CopilotSwitch />}
      {inApp && <CopilotDownload offerDownload={copilot} />}
      {inApp && <EditorViewSwitches />}
      {inApp && <LanguageSettings />}
      {inApp && <VimMappingSettings />}
      {editor.native && <InstalledEditors editor={editor} saving={saving} />}
    </fieldset>
  );
};

const InstalledEditors: FC<EditorSettingsProps> = ({ editor, saving }) => (
  <>
    {editor.query.error && (
      <ErrorNotice
        retry={() => {
          void editor.query.refetch();
        }}
      >
        {errorText(editor.query.error)}
      </ErrorNotice>
    )}
    {editor.query.isPending && <p>Finding installed editors…</p>}
    {editor.value && <EditorFields editor={editor} saving={saving} />}
  </>
);

const EditorFields: FC<EditorSettingsProps> = ({ editor, saving }) => {
  const { value, installed, change } = editor;

  if (!value) return null;

  const { description } = editorInfo(value.editor);

  return (
    <div className="settings-editor-fields">
      <EditorChoice
        value={value.editor}
        installed={installed}
        saving={saving}
        onChange={(id) => change({ ...value, editor: id })}
      />
      {!installed.includes(value.editor) && (
        <p role="status">Your saved editor is not installed. Choose another editor.</p>
      )}
      {description && <p className="settings-section-description">{description}</p>}
      <RemoteEditors editor={editor} saving={saving} />
    </div>
  );
};

const RemoteEditors: FC<EditorSettingsProps> = ({ editor, saving }) => {
  const { value, native, change } = editor;

  if (!value) return null;

  const { remote, remoteNeeds, machine } = editorInfo(value.editor);

  const origins = [
    ...new Set([...(native?.origins ?? []), ...value.hosts.map((host) => host.origin)]),
  ].filter((origin) => origin !== native?.home);

  const host = (origin: string, patch: Partial<EditorHost>) => {
    const previous = value.hosts.find((item) => item.origin === origin) ?? { origin, ssh: '' };

    change({
      ...value,
      hosts: [...value.hosts.filter((item) => item.origin !== origin), { ...previous, ...patch }],
    });
  };

  return (
    <>
      {' '}
      {origins.length > 0 && remote && (
        <div className="settings-editor-hosts">
          <h3>Remote projects</h3>
          <p className="settings-section-description">
            Optional. Use an SSH alias from this computer’s ~/.ssh/config. Visor stores no keys or
            passwords.
          </p>
          {remoteNeeds && <p className="settings-section-description">{remoteNeeds}</p>}
          {origins.map((origin) => (
            <EditorHostFields
              key={origin}
              origin={origin}
              mapping={value.hosts.find((item) => item.origin === origin)}
              machine={machine}
              saving={saving}
              onChange={(patch) => host(origin, patch)}
            />
          ))}
        </div>
      )}
    </>
  );
};

type EditorChoiceProps = {
  value: EditorId;
  installed: EditorId[];
  saving: boolean;
  onChange: (value: EditorId) => void;
};

const EditorChoice: FC<EditorChoiceProps> = ({ value, installed, saving, onChange }) => {
  const available = new Set(installed);

  return (
    <RadioGroup
      className="field"
      aria-label="Preferred editor"
      data-setting-id="editor.preferred"
      value={value}
      onChange={(id) => {
        if (z.validate(EditorIdSchema, id)) onChange(id);
      }}
      isDisabled={saving}
      data-setting-field
    >
      <Label>Preferred editor</Label>
      <div className="segmented">
        {EDITORS.filter(({ id }) => available.has(id)).map((editor) => (
          <Segment key={editor.id} value={editor.id}>
            <EditorIcon editor={editor.id} />
            {editor.name}
          </Segment>
        ))}
      </div>
    </RadioGroup>
  );
};

type EditorHostFieldsProps = {
  origin: string;
  mapping?: EditorHost;
  machine?: boolean;
  saving: boolean;
  onChange: (patch: Partial<EditorHost>) => void;
};

const EditorHostFields: FC<EditorHostFieldsProps> = ({
  origin,
  mapping,
  machine,
  saving,
  onChange,
}) => (
  <div className="settings-editor-host">
    <TextField
      className="field"
      value={mapping?.ssh ?? ''}
      onChange={(ssh) => onChange({ ssh })}
      isDisabled={saving}
      data-setting-field
    >
      <Label>SSH host for {origin}</Label>
      <Input placeholder="my-ssh-alias" />
    </TextField>
    {machine && (
      <TextField
        className="field"
        value={mapping?.herdrMachine ?? ''}
        onChange={(herdrMachine) => onChange({ herdrMachine: herdrMachine || undefined })}
        isDisabled={saving}
        data-setting-field
      >
        <Label>Herdr machine (optional)</Label>
        <Input placeholder="Existing machine name" />
      </TextField>
    )}
  </div>
);
