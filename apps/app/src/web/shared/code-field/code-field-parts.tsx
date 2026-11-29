import type { FC, ReactNode } from 'react';
import { Label } from 'react-aria-components';

export type CodeLanguage = { id: string; label: string };

export type CodeFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  language: CodeLanguage;
  maxLength: number;
  placeholder?: string;
  isDisabled?: boolean;
  isInvalid?: boolean;
  describedBy?: string;
};

type CodeFieldLabelProps = {
  label: string;
  labelId?: string;
  language: string;
  languageId?: string;
  children?: ReactNode;
};

export const CodeFieldLabel: FC<CodeFieldLabelProps> = ({
  label,
  labelId,
  language,
  languageId,
  children,
}) => (
  <div className="code-field-bar">
    <Label className="field-label" id={labelId} data-setting-label>
      {label}
    </Label>
    <span className="code-field-language" id={languageId}>
      {language}
    </span>
    {children}
  </div>
);
