import { insertNewline } from '@codemirror/commands';
import type { Extension } from '@codemirror/state';
import type { EditorView, KeyBinding } from '@codemirror/view';
import { useQuery } from '@tanstack/react-query';
import { useFieldVim } from '@visor/editor/vim/useFieldVim';
import { MAX_COMMIT_MESSAGE_LENGTH } from '@visor/shared/git/git';
import type { GitAction, GitActionResult, GitStatus, GitTarget } from '@visor/shared/git/git';
import { parseModelReferenceParts } from '@visor/shared/models/model-preferences';
import { modelReference } from '@visor/shared/types';
import type { ModelOption } from '@visor/shared/types';
import { IconButton, Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { toast } from '@visor/ui/toasts/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { useVimPreference } from '@visor/ui/vim/preference';
import { LoaderCircle, MessageSquare, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FC } from 'react';
import { Button, Form } from 'react-aria-components';

import { useUnavailable } from '~/web/runs/model/availability';
import { ModelPicker } from '~/web/runs/model/ModelPicker';
import { useAvailableModelCatalog } from '~/web/runs/model/queries';
import { settingsOptions } from '~/web/settings/data';
import { showSetting, usePendingSettings, useSettingChanges } from '~/web/settings/setting-changes';
import { useTextEditor } from '~/web/shared/useTextEditor';

import { gitCalls, gitTargetKey } from './git-api';

const commitKeys = (keys: readonly KeyBinding[]): readonly KeyBinding[] => [
  { key: 'Enter', run: insertNewline },
  ...keys.filter(({ key }) => key !== 'Mod-Enter'),
];

const EDITOR_ATTRIBUTES = {
  'aria-label': 'Commit message',
  'aria-multiline': 'true',
  role: 'textbox',
  spellcheck: 'true',
  autocorrect: 'off',
  autocapitalize: 'sentences',
};

type CommitMessageEditorProps = {
  value: string;
  onChange: (value: string) => void;
  isDisabled: boolean;
  vim?: Extension;
  onSubmit: () => void;
};

const CommitMessageEditor: FC<CommitMessageEditorProps> = ({
  value,
  onChange,
  isDisabled,
  vim,
  onSubmit,
}) => {
  const view = useRef<EditorView>(null);

  const host = useTextEditor({
    value,
    viewRef: view,
    isDisabled,
    placeholder: 'Commit message',
    vim,
    maxLength: MAX_COMMIT_MESSAGE_LENGTH,
    attributes: EDITOR_ATTRIBUTES,
    keyBindings: commitKeys,
    extensions: [],
    onChange,
    onKeyDown: (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        onSubmit();

        return true;
      }

      return false;
    },
    onPaste: () => false,
    onDrop: () => false,
  });

  return <div ref={host} className="git-commit-editor" />;
};

const useCommitModel = () => {
  const settings = useQuery(settingsOptions);
  const pending = usePendingSettings();
  const changes = useSettingChanges();
  const catalog = useAvailableModelCatalog();

  const raw = showSetting(settings.data?.settings.gitCommitModel, 'gitCommitModel', pending);
  const chosen = typeof raw === 'string' ? parseModelReferenceParts(raw) : undefined;
  const models = catalog.data?.models ?? [];
  const hidden = catalog.data?.hidden;

  const registered = chosen
    ? [...models, ...(hidden ?? [])].find(
        (model) => model.provider === chosen.provider && model.id === chosen.modelId,
      )
    : undefined;

  const { marks, unavailable } = useUnavailable(chosen, catalog.data?.runnable);

  return {
    chosen,
    models,
    hidden,
    selected:
      registered ??
      (chosen
        ? { provider: chosen.provider, id: chosen.modelId, name: chosen.modelId }
        : undefined),
    preferences: catalog.data?.preferences,
    marks,
    unavailable,
    isDisabled: catalog.isPending || Boolean(catalog.error),
    onChange: (model: ModelOption) => {
      changes.set(
        'gitCommitModel',
        modelReference(model.provider, model.id),
        'set the commit message model',
      );
    },
    onClear: () => {
      changes.set('gitCommitModel', undefined, 'reset the commit message model');
    },
  };
};

const isAbortError = (error: unknown) => error instanceof Error && error.name === 'AbortError';

const useGenerateCommitMessage = (
  target: GitTarget,
  model: { provider: string; modelId: string } | undefined,
  onMessage: (message: string) => void,
) => {
  const [generating, setGenerating] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const targetKey = gitTargetKey(target);

  useEffect(
    () => () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
      setGenerating(false);
    },
    [targetKey],
  );

  const toggle = async () => {
    if (controllerRef.current) {
      controllerRef.current.abort();
      controllerRef.current = null;
      setGenerating(false);

      return;
    }

    const controller = new AbortController();

    controllerRef.current = controller;
    setGenerating(true);

    const finish = () => {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setGenerating(false);
      }
    };

    const result = await gitCalls(target)
      .commitMessage(
        model ? { provider: model.provider, modelId: model.modelId } : {},
        controller.signal,
      )
      .catch((error: unknown) => {
        if (!controller.signal.aborted && !isAbortError(error)) {
          toast.error("Couldn't generate a commit message", { error });
        }

        return undefined;
      });

    finish();

    if (result && !controller.signal.aborted) onMessage(result.message);
  };

  return { generating, toggle };
};

type CommitToolbarProps = {
  staged: number;
  changed: number;
  canCommit: boolean;
  committing: boolean;
  generating: boolean;
  commitModel: ReturnType<typeof useCommitModel>;
  onGenerate: () => void;
  onAsk: () => void;
};

const CommitToolbar: FC<CommitToolbarProps> = ({
  staged,
  changed,
  canCommit,
  committing,
  generating,
  commitModel,
  onGenerate,
  onAsk,
}) => (
  <div className="git-commit-toolbar">
    <div className="git-commit-tools">
      <IconButton
        label={generating ? 'Cancel commit message generation' : 'Generate commit message'}
        className="git-commit-generate"
        isDisabled={committing || (!generating && staged === 0)}
        placement="top"
        onPress={onGenerate}
      >
        {generating ? (
          <LoaderCircle size={15} className="git-commit-spinner" />
        ) : (
          <Sparkles size={15} />
        )}
      </IconButton>
      <ModelPicker
        context="defaults"
        purpose="For commit messages"
        label="Commit message model"
        placeholder="Default model"
        models={commitModel.models}
        hidden={commitModel.hidden}
        selected={commitModel.selected}
        preferences={commitModel.preferences}
        unavailable={commitModel.unavailable}
        marks={commitModel.marks}
        isDisabled={commitModel.isDisabled || committing || generating}
        onChange={commitModel.onChange}
        onClear={commitModel.chosen ? commitModel.onClear : undefined}
      />
    </div>
    <div className="git-commit-buttons">
      <TooltipTrigger>
        <Button
          className="button button-quiet git-commit-ask"
          aria-label="Ask Visor to commit"
          isDisabled={changed === 0 || committing}
          onPress={onAsk}
        >
          <MessageSquare size={14} aria-hidden="true" />
          Ask Visor
        </Button>
        <Tooltip placement="top">Ask Visor to commit</Tooltip>
      </TooltipTrigger>
      <Button
        className="button button-primary git-commit-submit"
        type="submit"
        isDisabled={!canCommit}
      >
        {committing ? 'Committing…' : 'Commit'}
      </Button>
    </div>
  </div>
);

type CommitComposerProps = {
  target: GitTarget;
  status: GitStatus;
  message: string;
  onChange: (value: string) => void;
  run: (action: GitAction) => Promise<GitActionResult | undefined>;
  onAsk: () => void;
};

export const CommitComposer: FC<CommitComposerProps> = ({
  target,
  status,
  message,
  onChange,
  run,
  onAsk,
}) => {
  const vim = useFieldVim(useVimPreference(), {});
  const commitModel = useCommitModel();
  const generate = useGenerateCommitMessage(target, commitModel.chosen, onChange);
  const [committing, setCommitting] = useState(false);

  const staged = status.staged.length;
  const changed = staged + status.unstaged.length;
  const canCommit = Boolean(message.trim()) && staged > 0 && !committing && !generate.generating;

  const submit = async () => {
    if (!canCommit) return;

    setCommitting(true);

    await run({ kind: 'commit', message: message.trim() }).finally(() => setCommitting(false));
  };

  return (
    <footer className="git-panel-footer">
      <Form
        className="git-commit-box"
        validationBehavior="aria"
        {...{ [VIM.editor]: vim.mode, [VIM.pending]: vim.pending ? true : undefined }}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <CommitMessageEditor
          value={message}
          onChange={onChange}
          isDisabled={committing || generate.generating}
          vim={vim.extension}
          onSubmit={() => void submit()}
        />
        <CommitToolbar
          staged={staged}
          changed={changed}
          canCommit={canCommit}
          committing={committing}
          generating={generate.generating}
          commitModel={commitModel}
          onGenerate={() => void generate.toggle()}
          onAsk={onAsk}
        />
      </Form>
    </footer>
  );
};
