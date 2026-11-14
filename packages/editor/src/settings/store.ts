import {
  hasFields,
  isBoolean,
  isRecordOf,
  isStringList,
  persistedStore,
} from '@visor/ui/state/persisted';

export const AUTOSAVE_MODES = ['off', 'delay', 'leave'] as const;

export type AutosaveMode = (typeof AUTOSAVE_MODES)[number];

/** How one language differs from the rest on this device. Whatever's left out follows the rest. */
export type LanguageSetting = {
  width?: number;
  tabs?: boolean;
  wrap?: boolean;
  format?: boolean;
};

export type LanguageSettings = Readonly<Record<string, LanguageSetting>>;

/** How Visor's editor works on this device. */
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
  /** Whether Copilot suggests what comes next as you type, where it's installed and signed in. */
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
    // On, as LazyVim has them: scrolling 50,000 lines cost nothing measurable with them.
    indentGuides: true,
    // Costs a row and a small question after each pause, so on.
    breadcrumbs: true,
    symbolMap: false,
    inApp: false,
    formatOnSave: true,
    autosave: 'off',
    inlayHints: false,
    // On, since it only runs where the owner has installed it and signed in.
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
