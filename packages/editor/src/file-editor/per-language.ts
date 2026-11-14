import { Facet } from '@codemirror/state';
import type { CodeEditorConfig } from '@visor/shared/code/code';

import { editorSettings } from '../settings/store';
import { fileIndent, type IndentRule } from './indent';
import { languageSettings, setLanguageSettings } from './language-settings';
import { languageName } from './status';
import { setViewPreference, viewPreference } from './view-preferences';

/** Which file a state is showing, for what's asked about it by language. */
export const filePath = Facet.define<string, string>({ combine: ([path]) => path ?? '' });

const settingFor = (path: string) => languageSettings()[languageName(path)];

/** Whether long lines wrap in this file: its language's choice, or else the device's. */
export const wrapsIn = (path: string) => settingFor(path)?.wrap ?? viewPreference('wordWrap');

// A language that's chosen for itself keeps what it's told here, rather than a choice it would
// ignore, as `:set wrap` and Space u w would otherwise be.
export const setWrapIn = (path: string, on: boolean) => {
  const name = languageName(path);
  const setting = languageSettings()[name];

  if (setting?.wrap === undefined) setViewPreference('wordWrap', on);
  else setLanguageSettings({ ...languageSettings(), [name]: { ...setting, wrap: on } });
};

/** Whether saving this file runs the formatter: its language's choice, or else the device's. */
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

/** The indent extensions for a file, from everything that has a say in it. */
export const indentFor = (text: string, path: string, config?: CodeEditorConfig) =>
  fileIndent(text, path, {
    editorConfig: editorConfigRule(config),
    language: settingFor(path),
  });
