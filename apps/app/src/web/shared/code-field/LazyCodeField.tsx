import { preloadable } from '@visor/ui/preloadable';
import { Suspense } from 'react';

import { CodeFieldLabel, type CodeFieldProps } from './code-field-parts';
import './assets/code-field.css';

// The field brings CodeMirror and the syntax colors, so it loads when it first shows rather than
// with the page around it.
const Field = preloadable(() => import('./CodeField').then((module) => module.CodeField));

// The field's own shape while its code loads, a number for each line beside the text, so nothing
// around it moves when it arrives.
const FieldStandIn = ({ label, language, value, placeholder, isInvalid }: CodeFieldProps) => {
  const numbers = Array.from({ length: value.split('\n').length }, (_, at) => at + 1);

  return (
    <div className="code-field" inert>
      <CodeFieldLabel label={label} language={language.label} />
      <div className="code-field-box" data-invalid={isInvalid || undefined}>
        <div className="code-field-stand-in">
          <div className="code-field-stand-in-numbers">
            {numbers.map((number) => (
              <span key={number}>{number}</span>
            ))}
          </div>
          <div className="code-field-stand-in-text">
            {value || <span className="cm-placeholder">{placeholder}</span>}
          </div>
        </div>
      </div>
    </div>
  );
};

/** A few lines of code, colored as the code view colors them, loaded on first show. */
export const LazyCodeField = (props: CodeFieldProps) => (
  <Suspense fallback={<FieldStandIn {...props} />}>
    <Field {...props} />
  </Suspense>
);
