import { Facet } from '@codemirror/state';
import type { CodeEditorConfig } from '@visor/shared/code/code';

import { editorSettings } from '../settings/store';
import { fileIndent } from './indent';
import type { IndentRule } from './indent';
import { languageSettings, setLanguageSettings } from './language-settings';
import { languageName } from './status';
import { setViewPreference, viewPreference } from './view-preferences';

export const filePath = Facet.define<string, string>({ combine: ([path]) => path ?? '' });

const settingFor = (path: string) => languageSettings()[languageName(path)];

export const wrapsIn = (path: string) => settingFor(path)?.wrap ?? viewPreference('wordWrap');

export const setWrapIn = (path: string, on: boolean) => {
  const name = languageName(path);
  const setting = languageSettings()[name];

  if (setting?.wrap === undefined) setViewPreference('wordWrap', on);
  else setLanguageSettings({ ...languageSettings(), [name]: { ...setting, wrap: on } });
};

export const formatsIn = (path: string) =>
  settingFor(path)?.format ?? editorSettings.getState().formatOnSave;

const editorConfigRule = (config: CodeEditorConfig | undefined): IndentRule => {
  const style = config?.indentStyle;

  return {
    ...(style ? { tabs: style === 'tab' } : {}),
    ...(config?.indentSize ? { width: config.indentSize } : {}),
    ...(config?.tabWidth ? { tabWidth: config.tabWidth } : {}),
  };
};

export const indentFor = (text: string, path: string, config?: CodeEditorConfig) =>
  fileIndent(text, path, {
    editorConfig: editorConfigRule(config),
    language: settingFor(path),
  });
