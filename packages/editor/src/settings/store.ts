import {
  hasFields,
  isBoolean,
  isRecordOf,
  isStringList,
  persistedStore,
} from '@visor/ui/state/persisted';

export const AUTOSAVE_MODES = ['off', 'delay', 'leave'] as const;

export type AutosaveMode = (typeof AUTOSAVE_MODES)[number];

export type LanguageSetting = {
  width?: number;
  tabs?: boolean;
  wrap?: boolean;
  format?: boolean;
};

export type LanguageSettings = Readonly<Record<string, LanguageSetting>>;

export type EditorSettings = {
  wordWrap: boolean;
  relativeNumbers: boolean;
  indentGuides: boolean;
  breadcrumbs: boolean;
  symbolMap: boolean;
  /** Whether files open and edit in Visor rather than in an installed editor. */
  inApp: boolean;
  formatOnSave: boolean;
  autosave: AutosaveMode;
  inlayHints: boolean;
  copilot: boolean;
  languages: LanguageSettings;
  /** The languages of files opened here, which are what Settings offers to add. */
  languagesSeen: string[];
};

const MAX_WIDTH = 16;

export const isIndentWidth = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_WIDTH;

const isMode = (value: unknown): value is AutosaveMode =>
  AUTOSAVE_MODES.some((mode) => mode === value);

const optional = (value: unknown, valid: (value: unknown) => boolean) =>
  value === undefined || valid(value);

const isSetting = (value: unknown): value is LanguageSetting => {
  if (typeof value !== 'object' || value === null) return false;

  const { width, tabs, wrap, format } = value as Record<string, unknown>;

  return (
    optional(width, isIndentWidth) &&
    optional(tabs, isBoolean) &&
    optional(wrap, isBoolean) &&
    optional(format, isBoolean)
  );
};

export const editorSettings = persistedStore<EditorSettings>({
  key: 'visor:editor:settings',
  defaults: {
    wordWrap: false,
    relativeNumbers: false,
    indentGuides: true,
    breadcrumbs: true,
    symbolMap: false,
    inApp: false,
    formatOnSave: true,
    autosave: 'off',
    inlayHints: false,
    copilot: true,
    languages: {},
    languagesSeen: [],
  },
  accept: (value): value is EditorSettings =>
    hasFields<EditorSettings>(value, {
      wordWrap: isBoolean,
      relativeNumbers: isBoolean,
      indentGuides: isBoolean,
      breadcrumbs: isBoolean,
      symbolMap: isBoolean,
      inApp: isBoolean,
      formatOnSave: isBoolean,
      autosave: isMode,
      inlayHints: isBoolean,
      copilot: isBoolean,
      languages: (field) => isRecordOf(field, isSetting),
      languagesSeen: isStringList,
    }),
});
